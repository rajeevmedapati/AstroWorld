import express, { Router, type Request, type Response } from 'express';
import {
  birthProfileToUtcDate,
  type AIInterpretationContext,
  type PlanetName,
} from '../../../shared/index.ts';
import {
  findHouseIngressWindows,
  findPlanetSignIngresses,
  listDashaWindows,
  rankDomainWindows,
  scanTransits,
  TimingScanValidationError,
} from '../../../shared/engine/timingScan.ts';
import { supabase, isSupabaseConfigured } from '../services/supabaseService.ts';
import { parseAstrologyComputeRequest } from '../validation/astrologyComputeRequest.ts';
import { computeCanonicalChartWithConfiguredEphemeris, getInitializedConfiguredEphemerisProvider } from '../services/ephemeris/providerRuntime.ts';
import {
  getAtomicReplayStore,
  SharedReplayStoreUnavailableError,
  type AtomicReplayStore,
} from '../services/internal/atomicReplayStore.ts';
import {
  internalServiceAuthStatus,
  InternalServiceAuthError,
  loadInternalServiceAuthConfig,
  verifyInternalServiceRequest,
  type InternalServiceAuthConfig,
  type InternalServiceAuthInput,
} from '../services/internal/internalServiceAuth.ts';
import {
  consumeTimingCapabilityOnce,
  loadCapabilitySigningConfig,
  verifyTimingScanCapability,
  TimingCapabilityError,
  type CapabilitySigningConfig,
  type TimingScanCapabilityClaims,
} from '../services/internal/timingScanCapability.ts';
import {
  parseTimingScanRequest,
  type ParsedTimingScanRequest,
} from '../services/internal/timingScanRequest.ts';

export interface OwnedTimingChartContext {
  chartId: string;
  context: AIInterpretationContext;
}

export interface InternalTimingScanRouteDependencies {
  loadInternalAuthConfig: () => InternalServiceAuthConfig;
  loadCapabilityConfig: () => CapabilitySigningConfig;
  getReplayStore: () => AtomicReplayStore;
  verifyServiceRequest: (input: InternalServiceAuthInput) => ReturnType<typeof verifyInternalServiceRequest>;
  loadOwnedChartContext: (
    userId: string,
    chartId: string,
    evaluationDateUtc: Date,
  ) => Promise<OwnedTimingChartContext | null>;
  nowEpochSeconds: () => number;
}

export class TimingScanRouteError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly retryable: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    retryable = false,
  ) {
    super(message);
    this.name = 'TimingScanRouteError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }
}

function responseFailure(
  res: Response,
  status: number,
  errorCode: string,
  message: string,
  requestId?: string,
  details?: Record<string, unknown>,
  retryable = false,
) {
  return res.status(status).json({
    success: false,
    errorCode,
    message,
    requestId,
    retryable,
    ...(details ? { details } : {}),
  });
}

function mapAuthError(error: unknown): TimingScanRouteError {
  const mapped = internalServiceAuthStatus(error);
  return new TimingScanRouteError(
    mapped.status,
    mapped.code,
    mapped.message,
    mapped.details,
  );
}

function toDateRange(request: ParsedTimingScanRequest): { from: Date; to: Date } {
  return { from: request.fromUtc, to: request.toUtc };
}

function sanitizeCalculationManifest(
  context: AIInterpretationContext,
): Record<string, unknown> {
  const manifest = context.calculationManifest;
  if (!manifest) {
    throw new TimingScanRouteError(
      503,
      'CALCULATION_MANIFEST_UNAVAILABLE',
      'The calculation manifest is unavailable.',
    );
  }
  return {
    engineName: manifest.engineName,
    engineVersion: manifest.engineVersion,
    ephemerisDataset: manifest.ephemerisDataset,
    zodiacType: manifest.zodiacType,
    ayanamshaSystem: manifest.ayanamshaSystem,
    ayanamshaDegrees: manifest.ayanamshaDegrees,
    houseSystem: manifest.houseSystem,
    lunarNodeType: manifest.lunarNodeType,
    nutationApplied: manifest.nutationApplied,
    timeScaleUsed: manifest.timeScaleUsed,
    dashaYearDays: manifest.dashaYearDays,
    licenseComplianceMode: manifest.licenseComplianceMode,
  };
}

function createTimingEvidence(
  results: Record<string, unknown>,
): Array<Record<string, unknown>> {
  const records: Array<Record<string, unknown>> = [];

  const ingressResults = results.PLANET_SIGN_INGRESSES as
    | Record<string, Array<{ planet: PlanetName; timestampUtc: string; fromSign: string; toSign: string; precision: string }>>
    | undefined;
  if (ingressResults) {
    for (const [planet, events] of Object.entries(ingressResults)) {
      for (const event of events) {
        const instantKey = event.timestampUtc.replace(/[^0-9]/g, '');
        records.push({
          evidenceId: 'EVID_TIMING_INGRESS_' + planet.toUpperCase() + '_' + instantKey,
          category: 'TIMING',
          ruleReferenceCode: 'TIMING_PLANET_SIGN_INGRESS',
          factPath: 'transits.planetIngresses.' + planet + '.' + event.timestampUtc,
          valueType: 'COMPOSITE',
          canonicalValue: [event.fromSign, event.toSign, event.timestampUtc].join('|'),
          factValue: planet + ' sign ingress at ' + event.timestampUtc,
        });
      }
    }
  }

  const dashaResults = results.DASHA_WINDOWS as
    | Array<{ level: string; path: string; lord: string; startDateIso: string; endDateIso: string }>
    | undefined;
  if (dashaResults) {
    for (const period of dashaResults) {
      const pathToken = period.path.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase();
      for (const boundary of ['START', 'END'] as const) {
        const timestamp = boundary === 'START' ? period.startDateIso : period.endDateIso;
        records.push({
          evidenceId: 'EVID_DASHA_BOUNDARY_' + period.level + '_' + pathToken + '_' + boundary,
          category: 'DASHA',
          ruleReferenceCode: 'DASHA_PERIOD_BOUNDARY',
          factPath: 'dasha.timingScan.' + period.level + '.' + pathToken + '.' + boundary.toLowerCase(),
          valueType: 'TIMESTAMP',
          canonicalValue: timestamp,
          factValue: timestamp,
        });
      }
    }
  }

  const houseResults = results.HOUSE_INGRESS_WINDOWS as
    | Record<string, Array<{ planet: PlanetName; house: number; enterIso: string; exitIso: string | null; sign: string }>>
    | undefined;
  if (houseResults) {
    for (const [planet, windows] of Object.entries(houseResults)) {
      for (const window of windows) {
        records.push({
          evidenceId: 'EVID_TIMING_HOUSE_INGRESS_' + planet.toUpperCase() + '_' + window.house + '_' + window.enterIso.replace(/[^0-9]/g, ''),
          category: 'TIMING',
          ruleReferenceCode: 'TIMING_HOUSE_INGRESS_WINDOW',
          factPath: 'transits.houseIngressWindows.' + planet + '.' + window.house,
          valueType: 'COMPOSITE',
          canonicalValue: [window.enterIso, window.exitIso ?? '', window.sign].join('|'),
          factValue: window.enterIso + ' / ' + (window.exitIso ?? 'OPEN'),
        });
      }
    }
  }

  const rankedWindows = results.RANK_DOMAIN_WINDOWS as
    | Array<{ id: string; domain: string; precision: string; windowStartIso: string; windowEndIso: string; score: number; confluenceBasis: string }>
    | undefined;
  if (rankedWindows) {
    for (const window of rankedWindows) {
      records.push({
        evidenceId: 'EVID_TIMING_DOMAIN_WINDOW_' + window.id.replace(/[^A-Za-z0-9_-]/g, '_'),
        category: 'TIMING',
        ruleReferenceCode: 'TIMING_DOMAIN_WINDOW',
        factPath: 'timingSignals.rankedWindows.' + window.id,
        valueType: 'COMPOSITE',
        canonicalValue: [
          window.domain,
          window.windowStartIso,
          window.windowEndIso,
          String(window.score),
          window.confluenceBasis,
        ].join('|'),
        factValue: window.windowStartIso + ' / ' + window.windowEndIso,
      });
    }
  }

  const transitResult = results.SCAN_TRANSITS as
    | { fromIso: string; toIso: string; stepDays: number; sampleCount: number }
    | undefined;
  if (transitResult) {
    records.push({
      evidenceId: 'EVID_TIMING_SCAN_TRANSITS_' + transitResult.fromIso.replace(/[^0-9]/g, '') + '_' + transitResult.toIso.replace(/[^0-9]/g, ''),
      category: 'TIMING',
      ruleReferenceCode: 'TIMING_TRANSIT_SCAN',
      factPath: 'transits.timingScan.sampleCount',
      valueType: 'NUMBER',
      canonicalValue: transitResult.sampleCount,
      factValue: String(transitResult.sampleCount),
    });
  }

  return records;
}

async function defaultLoadOwnedChartContext(
  userId: string,
  chartId: string,
  evaluationDateUtc: Date,
): Promise<OwnedTimingChartContext | null> {
  if (!isSupabaseConfigured) {
    throw new TimingScanRouteError(
      503,
      'CHART_STORE_UNAVAILABLE',
      'Saved chart storage is not configured.',
      undefined,
      true,
    );
  }

  // Both predicates are mandatory: a service-role client does not receive Supabase RLS protection.
  const { data, error } = await supabase
    .from('kundli_charts')
    .select('id,user_id,name,year,month,day,hour,minute,second,latitude,longitude,timezone,city_name,gender')
    .eq('id', chartId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new TimingScanRouteError(
      503,
      'CHART_STORE_UNAVAILABLE',
      'Unable to load the authorized saved chart.',
      undefined,
      true,
    );
  }
  if (!data) return null;

  const profile = {
    name: data.name,
    year: data.year,
    month: data.month,
    day: data.day,
    hour: data.hour,
    minute: data.minute,
    ...(data.second !== null && data.second !== undefined ? { second: data.second } : {}),
    latitude: Number(data.latitude),
    longitude: Number(data.longitude),
    timezone: data.timezone,
    ...(data.city_name ? { cityName: data.city_name } : {}),
    ...(data.gender === 'male' || data.gender === 'female' || data.gender === 'other'
      ? { gender: data.gender }
      : {}),
  };

  const parsed = parseAstrologyComputeRequest({
    profile,
    evaluationDate: evaluationDateUtc.toISOString(),
  });
  if (!parsed.ok) {
    throw new TimingScanRouteError(
      500,
      'SAVED_CHART_INVALID',
      'The authorized saved chart does not satisfy the canonical profile contract.',
    );
  }

  const context = await computeCanonicalChartWithConfiguredEphemeris(
    parsed.profile,
    parsed.evaluationDate,
  );
  return { chartId: data.id, context };
}

function executeTimingOperations(
  context: AIInterpretationContext,
  request: ParsedTimingScanRequest,
  provider: Awaited<ReturnType<typeof getInitializedConfiguredEphemerisProvider>>,
): Record<string, unknown> {
  const { from, to } = toDateRange(request);
  const profile = context.birthProfile;
  const birthDateUtc = birthProfileToUtcDate(profile);
  const moon = context.planets.find((planet) => planet.name === 'Moon');
  if (!moon) {
    throw new TimingScanRouteError(500, 'CANONICAL_CHART_INCOMPLETE', 'The canonical chart has no Moon position.');
  }

  const results: Record<string, unknown> = {};
  for (const operation of request.operations) {
    switch (operation) {
      case 'SCAN_TRANSITS':
        results.SCAN_TRANSITS = scanTransits(
          context.planets,
          context.ascendant.signIndex,
          context.ashtakavarga,
          from,
          to,
          request.params.stepDays ?? 30,
          provider,
        );
        break;

      case 'PLANET_SIGN_INGRESSES': {
        const planets = request.params.planets ?? [];
        results.PLANET_SIGN_INGRESSES = Object.fromEntries(
          planets.map((planet) => [
            planet,
            findPlanetSignIngresses(
              planet,
              from,
              to,
              context.ascendant.signIndex,
              provider,
            ),
          ]),
        );
        break;
      }

      case 'HOUSE_INGRESS_WINDOWS': {
        const planets = request.params.planets ?? [];
        const house = request.params.house;
        if (house === undefined) {
          throw new TimingScanRouteError(400, 'VALIDATION_ERROR', 'A house is required for HOUSE_INGRESS_WINDOWS.');
        }
        results.HOUSE_INGRESS_WINDOWS = Object.fromEntries(
          planets.map((planet) => [
            planet,
            findHouseIngressWindows(
              planet,
              context.ascendant.signIndex,
              house,
              from,
              to,
              provider,
            ),
          ]),
        );
        break;
      }

      case 'DASHA_WINDOWS':
        results.DASHA_WINDOWS = listDashaWindows(
          moon.siderealLongitude,
          birthDateUtc,
          from,
          to,
          request.params.dashaLevel ?? 'ANTARDASHA',
        );
        break;

      case 'RANK_DOMAIN_WINDOWS': {
        const domain = request.params.domain;
        if (!domain) {
          throw new TimingScanRouteError(400, 'VALIDATION_ERROR', 'A domain is required for RANK_DOMAIN_WINDOWS.');
        }
        results.RANK_DOMAIN_WINDOWS = rankDomainWindows(
          domain,
          context.planets,
          context.ascendant.signIndex,
          context.ashtakavarga,
          moon.siderealLongitude,
          birthDateUtc,
          from,
          to,
          provider,
        ).map((window) => ({
          id: window.id,
          domain: window.domain,
          precision: window.precision,
          windowStartIso: window.windowStartIso,
          windowEndIso: window.windowEndIso,
          score: window.score,
          confluenceBasis: window.confluenceBasis,
        }));
        break;
      }
    }
  }
  return results;
}

export function createInternalTimingScanRouter(
  dependencies: Partial<InternalTimingScanRouteDependencies> = {},
): Router {
  const router = Router();
  const deps: InternalTimingScanRouteDependencies = {
    loadInternalAuthConfig: dependencies.loadInternalAuthConfig ?? loadInternalServiceAuthConfig,
    loadCapabilityConfig: dependencies.loadCapabilityConfig ?? loadCapabilitySigningConfig,
    getReplayStore: dependencies.getReplayStore ?? (() => getAtomicReplayStore()),
    verifyServiceRequest: dependencies.verifyServiceRequest ?? verifyInternalServiceRequest,
    loadOwnedChartContext: dependencies.loadOwnedChartContext ?? defaultLoadOwnedChartContext,
    nowEpochSeconds: dependencies.nowEpochSeconds ?? (() => Math.floor(Date.now() / 1000)),
  };

  router.post(
    '/',
    (req: Request, res: Response, next) => {
      const contentType = req.headers['content-type'] ?? '';
      if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
        return responseFailure(res, 400, 'VALIDATION_ERROR', 'Content-Type must be application/json.');
      }

      express.raw({ type: 'application/json', limit: '64kb' })(req, res, (error) => {
        if (error) {
          const status = (error as { status?: number }).status === 413 ? 413 : 400;
          return responseFailure(
            res,
            status,
            status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
            status === 413 ? 'Timing scan body exceeds 64 KB.' : 'Timing scan body could not be read.',
          );
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      let requestId: string | undefined;
      try {
        if (req.headers.origin) {
          return responseFailure(
            res,
            403,
            'FORBIDDEN_OPERATION',
            'Browser-origin requests are not accepted on internal service endpoints.',
          );
        }
        if (!Buffer.isBuffer(req.body)) {
          return responseFailure(res, 400, 'VALIDATION_ERROR', 'A raw JSON request body is required.');
        }
        const rawBody = req.body as Buffer;
        const authConfig = deps.loadInternalAuthConfig();
        const replayStore = deps.getReplayStore();

        const service = await deps.verifyServiceRequest({
          method: req.method,
          exactUrl: req.originalUrl,
          rawBodyBytes: rawBody,
          headers: req.headers as Record<string, string | string[] | undefined>,
          config: authConfig,
          replayStore,
          nowEpochSeconds: deps.nowEpochSeconds(),
        });
        if (service.serviceId !== 'astroworld-ai') {
          return responseFailure(res, 403, 'FORBIDDEN_OPERATION', 'Only the AI service can call the timing scan endpoint.');
        }

        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(rawBody.toString('utf8'));
        } catch {
          return responseFailure(res, 400, 'VALIDATION_ERROR', 'Timing scan body is not valid JSON.');
        }

        const capabilityConfig = deps.loadCapabilityConfig();
        const capabilityToken =
          parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
            ? (parsedBody as Record<string, unknown>).capabilityToken
            : undefined;
        if (typeof capabilityToken !== 'string') {
          return responseFailure(res, 400, 'VALIDATION_ERROR', 'A timing capability token is required.');
        }

        const claims = verifyTimingScanCapability(
          capabilityToken,
          capabilityConfig,
          deps.nowEpochSeconds(),
        );
        const parsed = parseTimingScanRequest(parsedBody, claims);
        requestId = parsed.requestId;

        await consumeTimingCapabilityOnce(claims, replayStore);

        const owned = await deps.loadOwnedChartContext(
          claims.sub,
          claims.chartId,
          parsed.toUtc,
        );
        if (!owned) {
          return responseFailure(res, 404, 'CHART_NOT_FOUND', 'The authorized chart was not found.', requestId);
        }

        const provider = await getInitializedConfiguredEphemerisProvider();
        const results = executeTimingOperations(owned.context, parsed, provider);
        const generatedEvidenceRecords = createTimingEvidence(results);

        return res.json({
          success: true,
          contractVersion: parsed.contractVersion,
          requestId,
          chartRefId: owned.chartId,
          fromUtc: parsed.fromUtc.toISOString(),
          toUtc: parsed.toUtc.toISOString(),
          calculationManifest: sanitizeCalculationManifest(owned.context),
          results,
          generatedEvidenceRecords,
        });
      } catch (error) {
        if (error instanceof SharedReplayStoreUnavailableError) {
          return responseFailure(
            res,
            503,
            'SHARED_REPLAY_STORE_REQUIRED',
            'A shared atomic replay store is required for internal timing scans.',
            requestId,
            undefined,
            true,
          );
        }
        if (error instanceof InternalServiceAuthError) {
          return responseFailure(res, error.status, error.code, error.message, requestId, error.details);
        }
        if (error instanceof TimingCapabilityError) {
          return responseFailure(res, error.status, error.code, error.message, requestId, error.details);
        }
        if (error instanceof TimingScanValidationError) {
          return responseFailure(res, 400, error.code, error.message, requestId, error.details);
        }
        if (error instanceof TimingScanRouteError) {
          return responseFailure(res, error.status, error.code, error.message, requestId, error.details, error.retryable);
        }
        const category = error instanceof Error ? error.name : 'UnknownError';
        console.error('[Internal Timing Scan] request failed:', category);
        return responseFailure(
          res,
          500,
          'INTERNAL_TIMING_SCAN_FAILED',
          'Unable to complete the authorized timing scan.',
          requestId,
        );
      }
    },
  );

  return router;
}

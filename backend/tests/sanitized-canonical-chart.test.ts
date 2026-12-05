import { beforeAll, describe, expect, it } from 'vitest';
import {
  computeCanonicalChart,
  TEST_BENCHMARK_PROFILE,
} from '../../shared/index.ts';
import {
  hashSanitizedCanonicalChart,
  sanitizeChartForAI,
  SanitizedChartError,
  type SanitizedCanonicalChartV1,
} from '../src/services/ai/sanitizedCanonicalChart.ts';
import { canonicalizeRfc8785 } from '../src/services/ai/canonicalJson.ts';

const EVALUATION_DATE = new Date('2026-12-05T07:00:00.000Z');
const CHART_REF_ID = '9d4d1e7c-4f3d-4a61-9f6e-8f8d2e2b4d51';

function buildContext() {
  return computeCanonicalChart(TEST_BENCHMARK_PROFILE, EVALUATION_DATE);
}

function sanitize(
  context: ReturnType<typeof buildContext>,
  overrides: Partial<Parameters<typeof sanitizeChartForAI>[1]> = {},
): SanitizedCanonicalChartV1 {
  return sanitizeChartForAI(context, {
    chartRefId: CHART_REF_ID,
    evaluationDateUtc: EVALUATION_DATE,
    ...overrides,
  });
}

function collectKeys(value: unknown, output = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, output);
    return output;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      output.add(key);
      collectKeys(child, output);
    }
  }
  return output;
}

describe('RFC 8785 canonical JSON', () => {
  it('sorts nested object keys while preserving array order', () => {
    expect(
      canonicalizeRfc8785({
        z: 1,
        a: { y: 2, b: 3 },
        items: [{ z: 4, a: 5 }, 6],
      }),
    ).toBe('{"a":{"b":3,"y":2},"items":[{"a":5,"z":4},6],"z":1}');
  });

  it('uses ECMAScript-compatible finite number serialization and canonicalizes negative zero', () => {
    expect(
      canonicalizeRfc8785([
        333333333.33333329,
        1e30,
        4.5,
        2e-3,
        1e-27,
        0.000001,
        1e-7,
        -0,
      ]),
    ).toBe('[333333333.3333333,1e+30,4.5,0.002,1e-27,0.000001,1e-7,0]');
  });

  it('preserves valid Unicode and uses JSON string escaping without Unicode normalization', () => {
    expect(canonicalizeRfc8785({ text: 'Rajeev 🚀 తెలుగు', escaped: 'quote" slash/ line\n' }))
      .toBe('{"escaped":"quote\\" slash/ line\\n","text":"Rajeev 🚀 తెలుగు"}');
    expect(canonicalizeRfc8785({ composed: '\u00e9', decomposed: 'e\u0301' }))
      .toBe('{"composed":"é","decomposed":"é"}');
  });

  it('supports empty containers and null', () => {
    expect(canonicalizeRfc8785({ emptyObject: {}, emptyArray: [], value: null }))
      .toBe('{"emptyArray":[],"emptyObject":{},"value":null}');
  });

  it.each([
    ['NaN', Number.NaN],
    ['positive infinity', Number.POSITIVE_INFINITY],
    ['negative infinity', Number.NEGATIVE_INFINITY],
    ['undefined', undefined],
    ['BigInt', BigInt(1)],
    ['symbol', Symbol('x')],
    ['function', () => 1],
    ['Date instance', new Date('2026-12-05T00:00:00.000Z')],
  ])('rejects unsupported values: %s', (_label, value) => {
    expect(() => canonicalizeRfc8785({ value })).toThrow(TypeError);
  });

  it('rejects sparse arrays, cycles, accessors, symbol keys and malformed surrogates', () => {
    const sparse: unknown[] = [];
    sparse.length = 1;
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const accessor = Object.defineProperty({}, 'value', {
      enumerable: true,
      get: () => 1,
    });
    const symbolKey = { value: 1, [Symbol('private')]: 2 };

    expect(() => canonicalizeRfc8785(sparse)).toThrow(TypeError);
    expect(() => canonicalizeRfc8785(circular)).toThrow(TypeError);
    expect(() => canonicalizeRfc8785(accessor)).toThrow(TypeError);
    expect(() => canonicalizeRfc8785(symbolKey)).toThrow(TypeError);
    expect(() => canonicalizeRfc8785('\ud800')).toThrow(TypeError);
    expect(() => canonicalizeRfc8785('\udc00')).toThrow(TypeError);
  });
});

describe('SanitizedCanonicalChart v1.0 allowlist and privacy boundary', () => {
  let context: ReturnType<typeof buildContext>;
  let sanitized: SanitizedCanonicalChartV1;

  beforeAll(() => {
    context = buildContext();
    sanitized = sanitize(context);
  });

  it('emits the required v1.0 root fields and no undeclared root fields', () => {
    expect(Object.keys(sanitized).sort()).toEqual([
      'ascendant',
      'ashtakavarga',
      'calculationManifest',
      'candidateTimingSignals',
      'chalit',
      'chartContentHashSha256',
      'chartRefId',
      'dasha',
      'doshas',
      'evaluationContext',
      'evidencePool',
      'houses',
      'jaimini',
      'panchanga',
      'planets',
      'schemaVersion',
      'strength',
      'transits',
      'upgrahas',
      'vargas',
      'yogas',
    ].sort());
    expect(sanitized.schemaVersion).toBe('1.0');
    expect(sanitized.chartRefId).toBe(CHART_REF_ID);
    expect(sanitized.chartContentHashSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(sanitized.planets).toHaveLength(9);
    expect(sanitized.houses).toHaveLength(12);
    expect(Object.keys(sanitized.vargas)).toHaveLength(17); // 16 charts + vargaConventions
  });

  it('recursively excludes direct identifiers, coordinates, time metadata, special points and prose', () => {
    const serialized = JSON.stringify(sanitized);
    const forbiddenKeys = [
      'birthProfile',
      'ephemeris',
      'generatedAtIso',
      'pastCalibration',
      'specialPoints',
      'observerLatitude',
      'observerLongitude',
      'timezoneIana',
      'utcOffsetSeconds',
      'isDstActive',
      'computedAtUtcIso',
      'sunriseUtc',
      'sunsetUtc',
      'purpose',
      'significance',
      'retrogradeDignityNote',
      'verdict',
      'classicalRule',
      'effects',
      'severity',
      'description',
      'mitigatingFactors',
      'remedies',
      'aspectDescription',
      'title',
      'activeFactors',
      'summary',
      'signification',
      'roleName',
      'methodology',
      'notes',
    ];
    const keys = collectKeys(sanitized);
    for (const key of forbiddenKeys) expect(keys.has(key), key).toBe(false);

    expect(serialized).not.toContain(TEST_BENCHMARK_PROFILE.name);
    expect(serialized).not.toContain(String(TEST_BENCHMARK_PROFILE.latitude));
    expect(serialized).not.toContain(String(TEST_BENCHMARK_PROFILE.longitude));
    expect(serialized).not.toContain(TEST_BENCHMARK_PROFILE.timezone);
    expect(serialized).not.toContain('2005-08-17');
    expect(serialized).not.toContain('00:02:00');
    expect(sanitized.evaluationContext.ageYearsFloor).toBe(21);
  });

  it('includes only structurally allowlisted nested fields', () => {
    expect(Object.keys(sanitized.calculationManifest).sort()).toEqual([
      'engineName',
      'engineVersion',
      'ephemerisDataset',
      'zodiacType',
      'ayanamshaSystem',
      'ayanamshaDegrees',
      'houseSystem',
      'lunarNodeType',
      'nutationApplied',
      'timeScaleUsed',
      'dashaYearDays',
      'licenseComplianceMode',
    ].sort());

    expect(Object.keys(sanitized.planets[0]).sort()).not.toContain('retrogradeDignityNote');
    expect(Object.keys(sanitized.houses[0]).sort()).not.toContain('significance');
    expect(Object.keys(sanitized.vargas.D10).sort()).not.toContain('purpose');
    expect(sanitized.vargas.vargaConventions.d60Method).toBeTruthy();
    expect(Object.keys(sanitized.panchanga)).toContain('isDayBirth');
    expect(Object.keys(sanitized.chalit.bhavas[0])).toContain('bhavaMadhya');
    expect(Object.keys(sanitized.jaimini.charaKarakas[0])).not.toContain('signification');
    expect(Object.keys(sanitized.jaimini.charaKarakas[0])).not.toContain('roleName');
  });

  it('uses complete Shadbala and the exact classical minimum, never heuristic verdicts', () => {
    expect(sanitized.strength.primaryMethodology).toBe('classical_full');
    expect(sanitized.strength.shadbala).toHaveLength(7);
    for (const item of sanitized.strength.shadbala) {
      expect(Object.keys(item)).not.toContain('verdict');
      expect(item.meetsClassicalMinimum).toBe(item.totalVirupas >= item.requiredVirupas);
    }
    expect(sanitized.strength.bhavaBala).toHaveLength(12);
    expect(sanitized.strength.avasthas).toHaveLength(9);
  });

  it('bounds Dasha timeline to the active MD/AD and only active pratyantardasha by default', () => {
    const activeMd = context.dasha.currentHierarchy.mahadasha;
    const activeAd = context.dasha.currentHierarchy.antardasha;
    const activePd = context.dasha.currentHierarchy.pratyantardasha;
    expect(sanitized.dasha.mahadashaTimeline).toHaveLength(1);
    expect(sanitized.dasha.mahadashaTimeline[0].period.path).toBe(activeMd.path);
    expect(sanitized.dasha.mahadashaTimeline[0].antardashas).toHaveLength(9);
    for (const ad of sanitized.dasha.mahadashaTimeline[0].antardashas) {
      if (ad.period.path === activeAd.path) {
        expect(ad.pratyantardashas?.map((period) => period.path)).toEqual([activePd.path]);
      } else {
        expect(ad.pratyantardashas).toBeUndefined();
      }
    }
  });

  it('includes pratyantardasha only for explicitly requested windows that overlap it', () => {
    const activePd = context.dasha.currentHierarchy.pratyantardasha;
    const requested = sanitize(context, {
      requestedWindowUtc: {
        fromUtc: activePd.startDateIso,
        toUtc: activePd.endDateIso,
      },
    });
    const pdPaths = requested.dasha.mahadashaTimeline
      .flatMap((md) => md.antardashas)
      .flatMap((ad) => ad.pratyantardashas ?? [])
      .map((period) => period.path);
    expect(pdPaths).toContain(activePd.path);
  });

  it('keeps Western aspects absent by default and emits them only with explicit preference', () => {
    for (const planet of sanitized.transits.planets) {
      expect(planet).not.toHaveProperty('westernOptionalAspectsToNatal');
    }
    const withWestern = sanitize(context, { includeWesternOverlay: true });
    for (const planet of withWestern.transits.planets) {
      expect(planet).toHaveProperty('westernOptionalAspectsToNatal');
    }
  });

  it('maps registered evidence selectors and fails closed on unknown evidence paths', () => {
    expect(sanitized.evidencePool.length).toBe(context.evidencePool.length);
    for (const item of sanitized.evidencePool) {
      expect(item.factPath.startsWith('/') || item.factPath.startsWith('selector:')).toBe(true);
      expect(Object.keys(item).sort()).toEqual([
        'evidenceId',
        'category',
        'sourceSystem',
        'ruleReferenceCode',
        'factPath',
        'factValue',
      ].sort());
    }

    const invalidContext = {
      ...context,
      evidencePool: context.evidencePool.map((record, index) =>
        index === 0 ? { ...record, factPath: 'unregistered.secret.path' } : record,
      ),
    } as typeof context;
    expect(() => sanitize(invalidContext)).toThrowError(
      expect.objectContaining({ code: 'UNREGISTERED_EVIDENCE_SELECTOR' }),
    );
  });

  it('does not mutate the deterministic source context during serialization', () => {
    const before = JSON.stringify(context);
    sanitize(context, { includeGender: true, includeWesternOverlay: true });
    expect(JSON.stringify(context)).toBe(before);
  });

  it('computes a stable SHA-256 hash and excludes chartRefId and requestedWindowUtc', () => {
    const changedId = {
      ...sanitized,
      chartRefId: 'c6cf0186-2f23-4fa4-9a32-df4f7fd11b3a',
    };
    expect(hashSanitizedCanonicalChart(changedId)).toBe(sanitized.chartContentHashSha256);

    const changedWindow = {
      ...sanitized,
      evaluationContext: {
        ...sanitized.evaluationContext,
        requestedWindowUtc: {
          fromUtc: '2027-01-01T00:00:00.000Z',
          toUtc: '2027-02-01T00:00:00.000Z',
        },
      },
    };
    expect(hashSanitizedCanonicalChart(changedWindow)).toBe(sanitized.chartContentHashSha256);
  });

  it('changes the hash when an included structural fact changes', () => {
    const changed = {
      ...sanitized,
      planets: sanitized.planets.map((planet, index) =>
        index === 0
          ? { ...planet, siderealLongitude: planet.siderealLongitude + 0.000001 }
          : planet,
      ),
    };
    expect(hashSanitizedCanonicalChart(changed)).not.toBe(sanitized.chartContentHashSha256);
  });

  it('rejects invalid chart references, requested windows and incomplete Shadbala', () => {
    expect(() => sanitize(context, { chartRefId: 'Test Native' })).toThrowError(
      expect.objectContaining({ code: 'INVALID_CHART_REF' }),
    );
    expect(() =>
      sanitize(context, {
        requestedWindowUtc: {
          fromUtc: '2027-02-01T00:00:00Z',
          toUtc: '2027-01-01T00:00:00Z',
        },
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_REQUESTED_WINDOW' }));

    const incomplete = {
      ...context,
      strength: { ...context.strength, completeShadbala: undefined },
    } as typeof context;
    expect(() => sanitize(incomplete)).toThrowError(
      expect.objectContaining({ code: 'FULL_SHADBALA_REQUIRED' }),
    );
  });
});

import type { PlanetName } from '../../../../shared/index.ts';
import type { TimingDomain } from '../../../../shared/engine/timingScan.ts';
import {
  MAX_TIMING_SCAN_HORIZON_DAYS,
  TIMING_SCAN_OPERATIONS,
  type TimingScanCapabilityClaims,
  type TimingScanOperation,
  TimingCapabilityError,
} from './timingScanCapability.ts';

export type TimingScanDashaLevel =
  | 'MAHADASHA'
  | 'ANTARDASHA'
  | 'PRATYANTARDASHA';

export interface TimingScanParams {
  domain?: TimingDomain;
  stepDays?: number;
  planets?: PlanetName[];
  house?: number;
  dashaLevel?: TimingScanDashaLevel;
}

export interface ParsedTimingScanRequest {
  contractVersion: '1.0';
  requestId: string;
  capabilityToken: string;
  operations: TimingScanOperation[];
  fromUtc: Date;
  toUtc: Date;
  params: TimingScanParams;
}

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PLANETS: readonly PlanetName[] = [
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
  'Rahu',
  'Ketu',
];

const DOMAINS: readonly TimingDomain[] = [
  'marriage',
  'relationship',
  'career',
  'finance',
  'wealth',
  'health',
  'education',
  'general',
];

const DASHA_LEVELS: readonly TimingScanDashaLevel[] = [
  'MAHADASHA',
  'ANTARDASHA',
  'PRATYANTARDASHA',
];

const ROOT_KEYS = [
  'contractVersion',
  'requestId',
  'capabilityToken',
  'operations',
  'fromUtc',
  'toUtc',
  'params',
].sort();

const PARAM_KEYS = [
  'domain',
  'stepDays',
  'planets',
  'house',
  'dashaLevel',
].sort();

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertExactKeys(
  value: Record<string, unknown>,
  expected: readonly string[],
  label: string,
): void {
  const keys = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (keys.length !== wanted.length || keys.some((key, index) => key !== wanted[index])) {
    throw new TimingCapabilityError(
      400,
      'VALIDATION_ERROR',
      label + ' contains unknown or missing fields.',
    );
  }
}

function parseUtcTimestamp(value: unknown, label: string): Date {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    throw new TimingCapabilityError(
      400,
      'VALIDATION_ERROR',
      label + ' must be a millisecond-precision UTC ISO timestamp.',
    );
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== value) {
    throw new TimingCapabilityError(
      400,
      'VALIDATION_ERROR',
      label + ' is not a valid canonical UTC timestamp.',
    );
  }
  return new Date(milliseconds);
}

function parseOperations(value: unknown): TimingScanOperation[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > TIMING_SCAN_OPERATIONS.length) {
    throw new TimingCapabilityError(
      400,
      'VALIDATION_ERROR',
      'operations must be a non-empty list of supported timing operations.',
    );
  }
  const seen = new Set<string>();
  const operations: TimingScanOperation[] = [];
  for (const operation of value) {
    if (
      typeof operation !== 'string' ||
      !TIMING_SCAN_OPERATIONS.includes(operation as TimingScanOperation) ||
      seen.has(operation)
    ) {
      throw new TimingCapabilityError(
        400,
        'VALIDATION_ERROR',
        'operations contains an unsupported or duplicate operation.',
      );
    }
    seen.add(operation);
    operations.push(operation as TimingScanOperation);
  }
  return operations;
}

function parseParams(value: unknown, operations: TimingScanOperation[]): TimingScanParams {
  if (!isPlainRecord(value)) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params must be a JSON object.');
  }

  for (const key of Object.keys(value)) {
    if (!PARAM_KEYS.includes(key)) {
      throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params contains an unsupported field.');
    }
  }

  const needsPlanetList =
    operations.includes('PLANET_SIGN_INGRESSES') ||
    operations.includes('HOUSE_INGRESS_WINDOWS');

  let planets: PlanetName[] | undefined;
  if (value.planets !== undefined) {
    if (
      !Array.isArray(value.planets) ||
      value.planets.length < 1 ||
      value.planets.length > PLANETS.length
    ) {
      throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.planets must contain 1 to 9 unique planets.');
    }
    const seen = new Set<string>();
    planets = [];
    for (const planet of value.planets) {
      if (
        typeof planet !== 'string' ||
        !PLANETS.includes(planet as PlanetName) ||
        seen.has(planet)
      ) {
        throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.planets contains an unsupported or duplicate planet.');
      }
      seen.add(planet);
      planets.push(planet as PlanetName);
    }
  }
  if (needsPlanetList && !planets) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.planets is required by the selected operation.');
  }
  if (!needsPlanetList && planets !== undefined) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.planets is not valid for the selected operations.');
  }

  let domain: TimingDomain | undefined;
  if (value.domain !== undefined) {
    if (typeof value.domain !== 'string' || !DOMAINS.includes(value.domain as TimingDomain)) {
      throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.domain is unsupported.');
    }
    domain = value.domain as TimingDomain;
  }
  if (operations.includes('RANK_DOMAIN_WINDOWS') && !domain) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.domain is required by RANK_DOMAIN_WINDOWS.');
  }
  if (!operations.includes('RANK_DOMAIN_WINDOWS') && domain !== undefined) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.domain is not valid without RANK_DOMAIN_WINDOWS.');
  }

  let house: number | undefined;
  if (value.house !== undefined) {
    if (typeof value.house !== 'number' || !Number.isInteger(value.house) || value.house < 1 || value.house > 12) {
      throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.house must be an integer from 1 through 12.');
    }
    house = value.house;
  }
  if (operations.includes('HOUSE_INGRESS_WINDOWS') && house === undefined) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.house is required by HOUSE_INGRESS_WINDOWS.');
  }
  if (!operations.includes('HOUSE_INGRESS_WINDOWS') && house !== undefined) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.house is not valid without HOUSE_INGRESS_WINDOWS.');
  }

  let dashaLevel: TimingScanDashaLevel | undefined;
  if (value.dashaLevel !== undefined) {
    if (typeof value.dashaLevel !== 'string' || !DASHA_LEVELS.includes(value.dashaLevel as TimingScanDashaLevel)) {
      throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.dashaLevel is unsupported.');
    }
    dashaLevel = value.dashaLevel as TimingScanDashaLevel;
  }
  if (
    dashaLevel !== undefined &&
    !operations.includes('DASHA_WINDOWS') &&
    !operations.includes('RANK_DOMAIN_WINDOWS')
  ) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.dashaLevel is not valid for the selected operations.');
  }

  let stepDays: number | undefined;
  if (value.stepDays !== undefined) {
    if (typeof value.stepDays !== 'number' || !Number.isInteger(value.stepDays) || value.stepDays < 1 || value.stepDays > 90) {
      throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.stepDays must be an integer from 1 through 90.');
    }
    stepDays = value.stepDays;
  }
  if (!operations.includes('SCAN_TRANSITS') && stepDays !== undefined) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'params.stepDays is not valid without SCAN_TRANSITS.');
  }

  return {
    ...(domain !== undefined ? { domain } : {}),
    ...(stepDays !== undefined ? { stepDays } : {}),
    ...(planets !== undefined ? { planets } : {}),
    ...(house !== undefined ? { house } : {}),
    ...(dashaLevel !== undefined ? { dashaLevel } : {}),
  };
}

export function parseTimingScanRequest(
  value: unknown,
  capability: TimingScanCapabilityClaims,
): ParsedTimingScanRequest {
  if (!isPlainRecord(value)) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'Timing scan request must be a JSON object.');
  }
  assertExactKeys(value, ROOT_KEYS, 'Timing scan request');

  if (value.contractVersion !== '1.0') {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'Timing scan contractVersion must be 1.0.');
  }
  if (typeof value.requestId !== 'string' || !UUID_V4_PATTERN.test(value.requestId)) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'requestId must be a UUID v4.');
  }
  if (value.requestId !== capability.requestId) {
    throw new TimingCapabilityError(403, 'FORBIDDEN_OPERATION', 'requestId does not match the timing capability.');
  }
  if (typeof value.capabilityToken !== 'string' || value.capabilityToken.length < 32 || value.capabilityToken.length > 8192) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'capabilityToken is invalid.');
  }

  const operations = parseOperations(value.operations);
  const allowed = new Set(capability.allowedOperations);
  if (operations.some((operation) => !allowed.has(operation))) {
    throw new TimingCapabilityError(403, 'FORBIDDEN_OPERATION', 'Requested timing operation is outside the capability allowlist.');
  }

  const fromUtc = parseUtcTimestamp(value.fromUtc, 'fromUtc');
  const toUtc = parseUtcTimestamp(value.toUtc, 'toUtc');
  const horizonMilliseconds = toUtc.getTime() - fromUtc.getTime();
  const horizonDays = horizonMilliseconds / 86400000;
  if (horizonMilliseconds <= 0) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'toUtc must be after fromUtc.');
  }
  if (
    horizonDays > MAX_TIMING_SCAN_HORIZON_DAYS ||
    horizonDays > capability.maxHorizonDays
  ) {
    throw new TimingCapabilityError(400, 'SCAN_HORIZON_EXCEEDED', 'Timing scan horizon exceeds 1,825 days.');
  }

  const allowedFrom = Date.parse(capability.allowedFromUtc);
  const allowedTo = Date.parse(capability.allowedToUtc);
  if (fromUtc.getTime() < allowedFrom || toUtc.getTime() > allowedTo) {
    throw new TimingCapabilityError(400, 'SCAN_HORIZON_EXCEEDED', 'Timing scan interval is outside the signed capability window.');
  }

  const params = parseParams(value.params, operations);
  if (operations.includes('SCAN_TRANSITS')) {
    const stepDays = params.stepDays ?? 30;
    const expectedSamples = Math.floor(horizonDays / stepDays) + 1;
    if (expectedSamples > 120) {
      const minStepDays = Math.floor(horizonDays / 120) + 1;
      throw new TimingCapabilityError(
        400,
        'EXCESSIVE_SAMPLING_REQUESTED',
        'Transit scan would exceed the 120-sample limit.',
        { minStepDays, expectedSamples },
      );
    }
    params.stepDays = stepDays;
  }

  return {
    contractVersion: '1.0',
    requestId: value.requestId,
    capabilityToken: value.capabilityToken,
    operations,
    fromUtc,
    toUtc,
    params,
  };
}

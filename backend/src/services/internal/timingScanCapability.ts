import {
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { AtomicReplayStore } from './atomicReplayStore.ts';

export const TIMING_SCAN_CAPABILITY_TTL_SECONDS = 120;
export const TIMING_SCAN_CAPABILITY_JTI_TTL_SECONDS = 180;
export const MAX_TIMING_SCAN_HORIZON_DAYS = 1825;

export const TIMING_SCAN_OPERATIONS = [
  'SCAN_TRANSITS',
  'PLANET_SIGN_INGRESSES',
  'HOUSE_INGRESS_WINDOWS',
  'DASHA_WINDOWS',
  'RANK_DOMAIN_WINDOWS',
] as const;

export type TimingScanOperation = typeof TIMING_SCAN_OPERATIONS[number];

export interface CapabilitySigningConfig {
  keys: Readonly<Record<string, string>>;
  activeKeyId: string;
}

export interface TimingScanCapabilityClaims {
  jti: string;
  iss: 'astroworld-backend';
  aud: 'astroworld-timing-scan';
  sub: string;
  chartId: string;
  requestId: string;
  allowedOperations: TimingScanOperation[];
  allowedFromUtc: string;
  allowedToUtc: string;
  maxHorizonDays: 1825;
  iat: number;
  exp: number;
}

export class TimingCapabilityError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'TimingCapabilityError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CLAIM_KEYS = [
  'jti',
  'iss',
  'aud',
  'sub',
  'chartId',
  'requestId',
  'allowedOperations',
  'allowedFromUtc',
  'allowedToUtc',
  'maxHorizonDays',
  'iat',
  'exp',
].sort();

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function parseCapabilitySigningConfig(
  keysJson: string | undefined,
  activeKeyId: string | undefined,
): CapabilitySigningConfig {
  if (!keysJson || !activeKeyId) {
    throw new TimingCapabilityError(
      503,
      'CAPABILITY_SIGNING_NOT_CONFIGURED',
      'Timing capability signing is not configured.',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(keysJson);
  } catch {
    throw new TimingCapabilityError(
      503,
      'CAPABILITY_SIGNING_CONFIG_INVALID',
      'Timing capability signing key configuration is invalid.',
    );
  }
  if (!isPlainRecord(parsed)) {
    throw new TimingCapabilityError(
      503,
      'CAPABILITY_SIGNING_CONFIG_INVALID',
      'Timing capability signing keys must be a JSON object.',
    );
  }

  const keys: Record<string, string> = {};
  for (const [keyId, secret] of Object.entries(parsed)) {
    if (!KEY_ID_PATTERN.test(keyId) || typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new TimingCapabilityError(
        503,
        'CAPABILITY_SIGNING_CONFIG_INVALID',
        'Timing capability key IDs or secret lengths are invalid.',
      );
    }
    keys[keyId] = secret;
  }
  if (!Object.prototype.hasOwnProperty.call(keys, activeKeyId)) {
    throw new TimingCapabilityError(
      503,
      'CAPABILITY_SIGNING_CONFIG_INVALID',
      'The active capability key ID is not present in the key ring.',
    );
  }
  return { keys, activeKeyId };
}

export function loadCapabilitySigningConfig(
  env: NodeJS.ProcessEnv = process.env,
): CapabilitySigningConfig {
  return parseCapabilitySigningConfig(
    env.CAPABILITY_SIGNING_KEYS_JSON,
    env.CAPABILITY_SIGNING_ACTIVE_KEY_ID,
  );
}

function parseCanonicalUtc(value: unknown, label: string): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', label + ' must be a millisecond-precision UTC ISO timestamp.');
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', label + ' is not a valid canonical UTC timestamp.');
  }
  return ms;
}

function validateOperationList(value: unknown): TimingScanOperation[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > TIMING_SCAN_OPERATIONS.length) {
    throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'allowedOperations must be a non-empty supported operation list.');
  }
  const seen = new Set<string>();
  const result: TimingScanOperation[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !TIMING_SCAN_OPERATIONS.includes(item as TimingScanOperation) || seen.has(item)) {
      throw new TimingCapabilityError(400, 'VALIDATION_ERROR', 'allowedOperations contains an unsupported or duplicate operation.');
    }
    seen.add(item);
    result.push(item as TimingScanOperation);
  }
  return result;
}

function validateClaimsShape(value: unknown, nowEpochSeconds: number): TimingScanCapabilityClaims {
  if (!isPlainRecord(value)) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability claims are invalid.');
  }
  const keys = Object.keys(value).sort();
  if (keys.length !== CLAIM_KEYS.length || keys.some((key, index) => key !== CLAIM_KEYS[index])) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability contains unknown or missing claims.');
  }

  const jti = value.jti;
  const sub = value.sub;
  const chartId = value.chartId;
  const requestId = value.requestId;
  const iat = value.iat;
  const exp = value.exp;

  if (
    typeof jti !== 'string' || !UUID_V4_PATTERN.test(jti) ||
    typeof sub !== 'string' || !UUID_PATTERN.test(sub) ||
    typeof chartId !== 'string' || !UUID_PATTERN.test(chartId) ||
    typeof requestId !== 'string' || !UUID_V4_PATTERN.test(requestId)
  ) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability identifiers are invalid.');
  }
  if (
    value.iss !== 'astroworld-backend' ||
    value.aud !== 'astroworld-timing-scan' ||
    value.maxHorizonDays !== MAX_TIMING_SCAN_HORIZON_DAYS ||
    !Number.isSafeInteger(iat) ||
    !Number.isSafeInteger(exp) ||
    exp !== (iat as number) + TIMING_SCAN_CAPABILITY_TTL_SECONDS ||
    (exp as number) <= nowEpochSeconds ||
    (iat as number) > nowEpochSeconds + 60
  ) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability is expired or has invalid issuer, audience or time claims.');
  }

  const allowedOperations = validateOperationList(value.allowedOperations);
  const fromMs = parseCanonicalUtc(value.allowedFromUtc, 'allowedFromUtc');
  const toMs = parseCanonicalUtc(value.allowedToUtc, 'allowedToUtc');
  const horizonDays = (toMs - fromMs) / 86400000;
  if (toMs <= fromMs || horizonDays > MAX_TIMING_SCAN_HORIZON_DAYS) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability contains an invalid or excessive authorized interval.');
  }

  return {
    jti,
    iss: 'astroworld-backend',
    aud: 'astroworld-timing-scan',
    sub,
    chartId,
    requestId,
    allowedOperations,
    allowedFromUtc: value.allowedFromUtc as string,
    allowedToUtc: value.allowedToUtc as string,
    maxHorizonDays: MAX_TIMING_SCAN_HORIZON_DAYS,
    iat: iat as number,
    exp: exp as number,
  };
}

function encodeBase64Url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function decodeBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability token encoding is invalid.');
  }
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.toString('base64url') !== value) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability token encoding is not canonical.');
  }
  return decoded;
}

function signParts(
  encodedHeader: string,
  encodedPayload: string,
  secret: string,
): string {
  return createHmac('sha256', secret)
    .update(encodedHeader + '.' + encodedPayload, 'ascii')
    .digest('base64url');
}

export function issueTimingScanCapability(input: {
  sub: string;
  chartId: string;
  requestId: string;
  allowedOperations: TimingScanOperation[];
  allowedFromUtc: string;
  allowedToUtc: string;
  config: CapabilitySigningConfig;
  nowEpochSeconds?: number;
}): { token: string; claims: TimingScanCapabilityClaims } {
  const now = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const claims = validateClaimsShape({
    jti: randomUUID(),
    iss: 'astroworld-backend',
    aud: 'astroworld-timing-scan',
    sub: input.sub,
    chartId: input.chartId,
    requestId: input.requestId,
    allowedOperations: input.allowedOperations,
    allowedFromUtc: input.allowedFromUtc,
    allowedToUtc: input.allowedToUtc,
    maxHorizonDays: MAX_TIMING_SCAN_HORIZON_DAYS,
    iat: now,
    exp: now + TIMING_SCAN_CAPABILITY_TTL_SECONDS,
  }, now);

  const header = { alg: 'HS256', typ: 'JWT', kid: input.config.activeKeyId };
  const encodedHeader = encodeBase64Url(JSON.stringify(header));
  const encodedPayload = encodeBase64Url(JSON.stringify(claims));
  const secret = input.config.keys[input.config.activeKeyId];
  if (!secret) {
    throw new TimingCapabilityError(503, 'CAPABILITY_SIGNING_CONFIG_INVALID', 'Active capability signing key is unavailable.');
  }
  const signature = signParts(encodedHeader, encodedPayload, secret);
  return { token: encodedHeader + '.' + encodedPayload + '.' + signature, claims };
}

export function verifyTimingScanCapability(
  token: string,
  config: CapabilitySigningConfig,
  nowEpochSeconds: number = Math.floor(Date.now() / 1000),
): TimingScanCapabilityClaims {
  if (typeof token !== 'string' || token.length > 8192) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability token is missing or invalid.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability token format is invalid.');
  }

  const headerBytes = decodeBase64Url(parts[0]);
  const payloadBytes = decodeBase64Url(parts[1]);
  const signatureBytes = decodeBase64Url(parts[2]);
  let header: unknown;
  let payload: unknown;
  try {
    header = JSON.parse(headerBytes.toString('utf8'));
    payload = JSON.parse(payloadBytes.toString('utf8'));
  } catch {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability token JSON is invalid.');
  }

  if (
    !isPlainRecord(header) ||
    Object.keys(header).sort().join(',') !== ['alg', 'kid', 'typ'].sort().join(',') ||
    header.alg !== 'HS256' ||
    header.typ !== 'JWT' ||
    typeof header.kid !== 'string' ||
    !KEY_ID_PATTERN.test(header.kid)
  ) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability token header is invalid.');
  }

  const secret = config.keys[header.kid];
  if (!secret) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability key ID is not recognized.');
  }
  const expected = Buffer.from(signParts(parts[0], parts[1], secret), 'base64url');
  if (signatureBytes.length !== expected.length || !timingSafeEqual(signatureBytes, expected)) {
    throw new TimingCapabilityError(401, 'UNAUTHORIZED_SERVICE', 'Timing capability signature is invalid.');
  }

  return validateClaimsShape(payload, nowEpochSeconds);
}

export async function consumeTimingCapabilityOnce(
  claims: TimingScanCapabilityClaims,
  store: AtomicReplayStore,
): Promise<void> {
  const consumed = await store.consumeOnce(
    'cap_jti:' + claims.jti,
    TIMING_SCAN_CAPABILITY_JTI_TTL_SECONDS,
  );
  if (!consumed) {
    throw new TimingCapabilityError(
      409,
      'CAPABILITY_ALREADY_CONSUMED',
      'Timing capability has already been consumed.',
    );
  }
}

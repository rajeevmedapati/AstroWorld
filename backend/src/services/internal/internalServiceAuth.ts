import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { AtomicReplayStore } from './atomicReplayStore.ts';

export const INTERNAL_NONCE_TTL_SECONDS = 120;
export const INTERNAL_CLOCK_SKEW_SECONDS = 60;

export const INTERNAL_SERVICE_PATHS = {
  'astroworld-backend': ['/internal/v1/interpret'],
  'astroworld-ai': ['/internal/v1/engine/timing-scan'],
} as const;

export type InternalServiceId = keyof typeof INTERNAL_SERVICE_PATHS;

export interface InternalServiceAuthConfig {
  keys: Readonly<Record<string, string>>;
  activeKeyId: string;
}

export interface InternalServiceHeaders {
  'X-Service-Id': string;
  'X-Key-Id': string;
  'X-Timestamp': string;
  'X-Nonce': string;
  'X-Signature': string;
}

export interface InternalServiceAuthInput {
  method: string;
  exactUrl: string;
  rawBodyBytes: Uint8Array;
  headers: Readonly<Record<string, string | string[] | undefined>>;
  config: InternalServiceAuthConfig;
  replayStore: AtomicReplayStore;
  nowEpochSeconds?: number;
}

export class InternalServiceAuthError extends Error {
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
    this.name = 'InternalServiceAuthError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const NONCE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function parseInternalServiceAuthConfig(
  keysJson: string | undefined,
  activeKeyId: string | undefined,
): InternalServiceAuthConfig {
  if (!keysJson || !activeKeyId) {
    throw new InternalServiceAuthError(
      503,
      'INTERNAL_AUTH_NOT_CONFIGURED',
      'Internal service authentication is not configured.',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(keysJson);
  } catch {
    throw new InternalServiceAuthError(
      503,
      'INTERNAL_AUTH_CONFIG_INVALID',
      'Internal service authentication key configuration is invalid.',
    );
  }
  if (!isPlainObject(parsed)) {
    throw new InternalServiceAuthError(
      503,
      'INTERNAL_AUTH_CONFIG_INVALID',
      'Internal service authentication keys must be a JSON object.',
    );
  }

  const keys: Record<string, string> = {};
  for (const [keyId, secret] of Object.entries(parsed)) {
    if (!KEY_ID_PATTERN.test(keyId) || typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new InternalServiceAuthError(
        503,
        'INTERNAL_AUTH_CONFIG_INVALID',
        'Internal service authentication key IDs or secret lengths are invalid.',
      );
    }
    keys[keyId] = secret;
  }

  if (!Object.prototype.hasOwnProperty.call(keys, activeKeyId)) {
    throw new InternalServiceAuthError(
      503,
      'INTERNAL_AUTH_CONFIG_INVALID',
      'The active internal service key ID is not present in the configured key ring.',
    );
  }

  return { keys, activeKeyId };
}

export function loadInternalServiceAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): InternalServiceAuthConfig {
  return parseInternalServiceAuthConfig(
    env.INTERNAL_AUTH_KEYS_JSON,
    env.INTERNAL_AUTH_ACTIVE_KEY_ID,
  );
}

export function isAllowedInternalServicePath(
  serviceId: string,
  method: string,
  exactPath: string,
): serviceId is InternalServiceId {
  if (method.toUpperCase() !== 'POST') return false;
  const allowlist = INTERNAL_SERVICE_PATHS[serviceId as InternalServiceId];
  return Array.isArray(allowlist) && allowlist.includes(exactPath as never);
}

export function buildInternalServiceCanonicalString(input: {
  method: string;
  exactPath: string;
  serviceId: string;
  keyId: string;
  timestamp: string;
  nonce: string;
  rawBodyBytes: Uint8Array;
}): string {
  const bodySha256 = createHash('sha256')
    .update(Buffer.from(input.rawBodyBytes))
    .digest('hex');

  return [
    input.method.toUpperCase(),
    input.exactPath,
    input.serviceId,
    input.keyId,
    input.timestamp,
    input.nonce,
    bodySha256,
  ].join('\n');
}

export function createInternalServiceSignature(input: {
  method: string;
  exactPath: string;
  serviceId: InternalServiceId;
  rawBodyBytes: Uint8Array;
  config: InternalServiceAuthConfig;
  nowEpochSeconds?: number;
  nonce?: string;
}): InternalServiceHeaders {
  if (!isAllowedInternalServicePath(input.serviceId, input.method, input.exactPath)) {
    throw new InternalServiceAuthError(
      403,
      'FORBIDDEN_OPERATION',
      'The service is not allowed to call this internal method and path.',
    );
  }

  const keyId = input.config.activeKeyId;
  const secret = input.config.keys[keyId];
  if (!secret) {
    throw new InternalServiceAuthError(
      503,
      'INTERNAL_AUTH_CONFIG_INVALID',
      'The active internal service key is not available.',
    );
  }

  const timestamp = String(input.nowEpochSeconds ?? Math.floor(Date.now() / 1000));
  const nonce = input.nonce ?? randomUUID();
  if (!/^(0|[1-9][0-9]{0,12})$/.test(timestamp) || !NONCE_PATTERN.test(nonce)) {
    throw new InternalServiceAuthError(
      400,
      'VALIDATION_ERROR',
      'Internal timestamp or nonce is invalid.',
    );
  }

  const canonicalString = buildInternalServiceCanonicalString({
    method: input.method,
    exactPath: input.exactPath,
    serviceId: input.serviceId,
    keyId,
    timestamp,
    nonce,
    rawBodyBytes: input.rawBodyBytes,
  });
  const signature = createHmac('sha256', secret)
    .update(canonicalString, 'utf8')
    .digest('hex');

  return {
    'X-Service-Id': input.serviceId,
    'X-Key-Id': keyId,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Signature': signature,
  };
}

function readHeader(
  headers: Readonly<Record<string, string | string[] | undefined>>,
  name: string,
): string | undefined {
  const wanted = name.toLowerCase();
  for (const [key, rawValue] of Object.entries(headers)) {
    if (key.toLowerCase() !== wanted) continue;
    if (Array.isArray(rawValue)) return undefined;
    return rawValue;
  }
  return undefined;
}

export async function verifyInternalServiceRequest(
  input: InternalServiceAuthInput,
): Promise<{ serviceId: InternalServiceId; keyId: string; nonce: string }> {
  const method = input.method.toUpperCase();
  if (input.exactUrl.includes('?') || input.exactUrl.includes('#')) {
    throw new InternalServiceAuthError(
      400,
      'VALIDATION_ERROR',
      'Queries and fragments are not allowed on internal POST endpoints.',
    );
  }

  const serviceId = readHeader(input.headers, 'X-Service-Id');
  const keyId = readHeader(input.headers, 'X-Key-Id');
  const timestamp = readHeader(input.headers, 'X-Timestamp');
  const nonce = readHeader(input.headers, 'X-Nonce');
  const signature = readHeader(input.headers, 'X-Signature');

  if (!serviceId || !keyId || !timestamp || !nonce || !signature) {
    throw new InternalServiceAuthError(
      401,
      'UNAUTHORIZED_SERVICE',
      'Internal service authentication headers are missing.',
    );
  }
  if (!KEY_ID_PATTERN.test(keyId) || !NONCE_PATTERN.test(nonce) || !SIGNATURE_PATTERN.test(signature)) {
    throw new InternalServiceAuthError(
      401,
      'UNAUTHORIZED_SERVICE',
      'Internal service authentication headers are malformed.',
    );
  }
  if (!isAllowedInternalServicePath(serviceId, method, input.exactUrl)) {
    throw new InternalServiceAuthError(
      403,
      'FORBIDDEN_OPERATION',
      'The service is not allowed to call this internal method and path.',
    );
  }
  if (!/^(0|[1-9][0-9]{0,12})$/.test(timestamp)) {
    throw new InternalServiceAuthError(
      401,
      'UNAUTHORIZED_SERVICE',
      'Internal request timestamp is invalid.',
    );
  }

  const now = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) ||
      Math.abs(now - timestampSeconds) > INTERNAL_CLOCK_SKEW_SECONDS) {
    throw new InternalServiceAuthError(
      401,
      'UNAUTHORIZED_SERVICE',
      'Internal request timestamp is outside the allowed clock window.',
    );
  }

  const secret = input.config.keys[keyId];
  if (!secret) {
    throw new InternalServiceAuthError(
      401,
      'UNAUTHORIZED_SERVICE',
      'Internal request key ID is not recognized.',
    );
  }

  const canonicalString = buildInternalServiceCanonicalString({
    method,
    exactPath: input.exactUrl,
    serviceId,
    keyId,
    timestamp,
    nonce,
    rawBodyBytes: input.rawBodyBytes,
  });
  const expected = createHmac('sha256', secret)
    .update(canonicalString, 'utf8')
    .digest();
  const received = Buffer.from(signature, 'hex');
  if (received.length !== expected.length || !timingSafeEqual(expected, received)) {
    throw new InternalServiceAuthError(
      401,
      'UNAUTHORIZED_SERVICE',
      'Internal request signature is invalid.',
    );
  }

  const consumed = await input.replayStore.consumeOnce(
    'internal_nonce:' + serviceId + ':' + nonce,
    INTERNAL_NONCE_TTL_SECONDS,
  );
  if (!consumed) {
    throw new InternalServiceAuthError(
      409,
      'REPLAY_DETECTED',
      'Internal request nonce has already been used.',
    );
  }

  return { serviceId, keyId, nonce };
}

export function internalServiceAuthStatus(error: unknown): {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  if (error instanceof InternalServiceAuthError) {
    return {
      status: error.status,
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  }
  return {
    status: 503,
    code: 'INTERNAL_AUTH_UNAVAILABLE',
    message: 'Internal service authentication is temporarily unavailable.',
  };
}

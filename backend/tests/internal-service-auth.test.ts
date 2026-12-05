import { describe, expect, it } from 'vitest';
import {
  createInternalServiceSignature,
  verifyInternalServiceRequest,
  parseInternalServiceAuthConfig,
  InternalServiceAuthError,
} from '../src/services/internal/internalServiceAuth.ts';
import {
  InMemoryAtomicReplayStore,
  getAtomicReplayStore,
  clearConfiguredAtomicReplayStore,
  SharedReplayStoreUnavailableError,
} from '../src/services/internal/atomicReplayStore.ts';
import {
  issueTimingScanCapability,
  verifyTimingScanCapability,
  consumeTimingCapabilityOnce,
  parseCapabilitySigningConfig,
  TimingCapabilityError,
} from '../src/services/internal/timingScanCapability.ts';
import { parseTimingScanRequest } from '../src/services/internal/timingScanRequest.ts';
import {
  calculateTimingScanSampleBudget,
  TimingScanValidationError,
} from '../../shared/engine/timingScan.ts';

const SERVICE_NOW = 1_798_465_200;
const AUTH_SECRET_OLD = 'old-service-key-'.padEnd(48, 'o');
const AUTH_SECRET_NEW = 'new-service-key-'.padEnd(48, 'n');
const CAP_SECRET_OLD = 'old-capability-key-'.padEnd(48, 'o');
const CAP_SECRET_NEW = 'new-capability-key-'.padEnd(48, 'n');

const SERVICE_CONFIG = parseInternalServiceAuthConfig(
  JSON.stringify({ old: AUTH_SECRET_OLD, current: AUTH_SECRET_NEW }),
  'current',
);
const CAPABILITY_CONFIG = parseCapabilitySigningConfig(
  JSON.stringify({ old: CAP_SECRET_OLD, current: CAP_SECRET_NEW }),
  'current',
);

const USER_ID = 'b1b6d7e4-5c67-4a4e-8ef3-1b4fb2a44201';
const CHART_ID = 'a6d3099b-0f0b-4e36-9d90-7ab2ce8b4d21';
const REQUEST_ID = '7f2f3bf8-a2e6-4ff5-85cc-6ca4626b9444';
const FROM = '2026-12-05T00:00:00.000Z';
const TO = '2027-04-04T00:00:00.000Z';

function makeCapability() {
  return issueTimingScanCapability({
    sub: USER_ID,
    chartId: CHART_ID,
    requestId: REQUEST_ID,
    allowedOperations: ['SCAN_TRANSITS', 'DASHA_WINDOWS'],
    allowedFromUtc: FROM,
    allowedToUtc: TO,
    config: CAPABILITY_CONFIG,
    nowEpochSeconds: SERVICE_NOW,
  });
}

describe('internal service HMAC authentication', () => {
  it('signs exact raw body bytes and verifies the caller/path contract', async () => {
    const body = Buffer.from('{"contractVersion":"1.0","value":1}', 'utf8');
    const headers = createInternalServiceSignature({
      method: 'POST',
      exactPath: '/internal/v1/engine/timing-scan',
      serviceId: 'astroworld-ai',
      rawBodyBytes: body,
      config: SERVICE_CONFIG,
      nowEpochSeconds: SERVICE_NOW,
      nonce: 'b8c3f0d3-6f6d-4c1f-b58a-1f8d8a4adf10',
    });
    const store = new InMemoryAtomicReplayStore();
    const verified = await verifyInternalServiceRequest({
      method: 'POST',
      exactUrl: '/internal/v1/engine/timing-scan',
      rawBodyBytes: body,
      headers,
      config: SERVICE_CONFIG,
      replayStore: store,
      nowEpochSeconds: SERVICE_NOW,
    });

    expect(verified).toEqual({
      serviceId: 'astroworld-ai',
      keyId: 'current',
      nonce: headers['X-Nonce'],
    });
  });

  it('rejects a one-byte raw-body change even when parsed JSON would be equivalent', async () => {
    const body = Buffer.from('{"value":1}', 'utf8');
    const headers = createInternalServiceSignature({
      method: 'POST',
      exactPath: '/internal/v1/engine/timing-scan',
      serviceId: 'astroworld-ai',
      rawBodyBytes: body,
      config: SERVICE_CONFIG,
      nowEpochSeconds: SERVICE_NOW,
    });

    await expect(
      verifyInternalServiceRequest({
        method: 'POST',
        exactUrl: '/internal/v1/engine/timing-scan',
        rawBodyBytes: Buffer.from('{"value": 1}', 'utf8'),
        headers,
        config: SERVICE_CONFIG,
        replayStore: new InMemoryAtomicReplayStore(),
        nowEpochSeconds: SERVICE_NOW,
      }),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED_SERVICE' });
  });

  it('supports dual-key verification during rotation while signing with the active key', async () => {
    const oldKeyConfig = parseInternalServiceAuthConfig(
      JSON.stringify({ old: AUTH_SECRET_OLD }),
      'old',
    );
    const body = Buffer.from('{}', 'utf8');
    const oldHeaders = createInternalServiceSignature({
      method: 'POST',
      exactPath: '/internal/v1/engine/timing-scan',
      serviceId: 'astroworld-ai',
      rawBodyBytes: body,
      config: oldKeyConfig,
      nowEpochSeconds: SERVICE_NOW,
    });

    await expect(
      verifyInternalServiceRequest({
        method: 'POST',
        exactUrl: '/internal/v1/engine/timing-scan',
        rawBodyBytes: body,
        headers: oldHeaders,
        config: SERVICE_CONFIG,
        replayStore: new InMemoryAtomicReplayStore(),
        nowEpochSeconds: SERVICE_NOW,
      }),
    ).resolves.toMatchObject({ keyId: 'old' });

    const newHeaders = createInternalServiceSignature({
      method: 'POST',
      exactPath: '/internal/v1/engine/timing-scan',
      serviceId: 'astroworld-ai',
      rawBodyBytes: body,
      config: SERVICE_CONFIG,
      nowEpochSeconds: SERVICE_NOW,
    });
    expect(newHeaders['X-Key-Id']).toBe('current');
  });

  it('rejects replayed nonce, query strings, wrong service path, method and expired timestamps', async () => {
    const body = Buffer.from('{}', 'utf8');
    const headers = createInternalServiceSignature({
      method: 'POST',
      exactPath: '/internal/v1/engine/timing-scan',
      serviceId: 'astroworld-ai',
      rawBodyBytes: body,
      config: SERVICE_CONFIG,
      nowEpochSeconds: SERVICE_NOW,
    });
    const store = new InMemoryAtomicReplayStore();

    await verifyInternalServiceRequest({
      method: 'POST',
      exactUrl: '/internal/v1/engine/timing-scan',
      rawBodyBytes: body,
      headers,
      config: SERVICE_CONFIG,
      replayStore: store,
      nowEpochSeconds: SERVICE_NOW,
    });
    await expect(
      verifyInternalServiceRequest({
        method: 'POST',
        exactUrl: '/internal/v1/engine/timing-scan',
        rawBodyBytes: body,
        headers,
        config: SERVICE_CONFIG,
        replayStore: store,
        nowEpochSeconds: SERVICE_NOW,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'REPLAY_DETECTED' });

    await expect(
      verifyInternalServiceRequest({
        method: 'POST',
        exactUrl: '/internal/v1/engine/timing-scan?debug=true',
        rawBodyBytes: body,
        headers,
        config: SERVICE_CONFIG,
        replayStore: new InMemoryAtomicReplayStore(),
        nowEpochSeconds: SERVICE_NOW,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    await expect(
      verifyInternalServiceRequest({
        method: 'GET',
        exactUrl: '/internal/v1/engine/timing-scan',
        rawBodyBytes: body,
        headers,
        config: SERVICE_CONFIG,
        replayStore: new InMemoryAtomicReplayStore(),
        nowEpochSeconds: SERVICE_NOW,
      }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_OPERATION' });

    await expect(
      verifyInternalServiceRequest({
        method: 'POST',
        exactUrl: '/internal/v1/interpret',
        rawBodyBytes: body,
        headers,
        config: SERVICE_CONFIG,
        replayStore: new InMemoryAtomicReplayStore(),
        nowEpochSeconds: SERVICE_NOW,
      }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_OPERATION' });

    await expect(
      verifyInternalServiceRequest({
        method: 'POST',
        exactUrl: '/internal/v1/engine/timing-scan',
        rawBodyBytes: body,
        headers: {
          ...headers,
          'X-Timestamp': String(SERVICE_NOW - 61),
        },
        config: SERVICE_CONFIG,
        replayStore: new InMemoryAtomicReplayStore(),
        nowEpochSeconds: SERVICE_NOW,
      }),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED_SERVICE' });
  });

  it('requires a configured shared replay store in production and staging', () => {
    clearConfiguredAtomicReplayStore();
    expect(() => getAtomicReplayStore('production')).toThrow(SharedReplayStoreUnavailableError);
    expect(() => getAtomicReplayStore('staging')).toThrow(SharedReplayStoreUnavailableError);
    expect(getAtomicReplayStore('development')).toBeInstanceOf(InMemoryAtomicReplayStore);
  });

  it('rejects weak secrets and invalid active key IDs', () => {
    expect(() => parseInternalServiceAuthConfig('{"active":"too-short"}', 'active'))
      .toThrow(InternalServiceAuthError);
    expect(() => parseInternalServiceAuthConfig('{"old":"' + AUTH_SECRET_OLD + '"}', 'missing'))
      .toThrow(InternalServiceAuthError);
  });
});

describe('one-time timing capability tokens', () => {
  it('issues and verifies a strictly bound 120-second HS256 capability', () => {
    const issued = makeCapability();
    const claims = verifyTimingScanCapability(
      issued.token,
      CAPABILITY_CONFIG,
      SERVICE_NOW,
    );
    expect(claims).toMatchObject({
      iss: 'astroworld-backend',
      aud: 'astroworld-timing-scan',
      sub: USER_ID,
      chartId: CHART_ID,
      requestId: REQUEST_ID,
      maxHorizonDays: 1825,
      iat: SERVICE_NOW,
      exp: SERVICE_NOW + 120,
    });
    expect(claims.jti).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('rejects expiry, tampering, and capabilities issued for a different request', () => {
    const issued = makeCapability();
    expect(() =>
      verifyTimingScanCapability(issued.token, CAPABILITY_CONFIG, SERVICE_NOW + 120),
    ).toThrow(TimingCapabilityError);

    const parts = issued.token.split('.');
    const tampered = parts[0] + '.' + parts[1] + '.' + 'A'.repeat(43);
    expect(() => verifyTimingScanCapability(tampered, CAPABILITY_CONFIG, SERVICE_NOW))
      .toThrow(TimingCapabilityError);

    const mismatchedRequest = issueTimingScanCapability({
      sub: USER_ID,
      chartId: CHART_ID,
      requestId: '7f2f3bf8-a2e6-4ff5-85cc-6ca4626b9445',
      allowedOperations: ['SCAN_TRANSITS'],
      allowedFromUtc: FROM,
      allowedToUtc: TO,
      config: CAPABILITY_CONFIG,
      nowEpochSeconds: SERVICE_NOW,
    });
    const request = {
      contractVersion: '1.0',
      requestId: REQUEST_ID,
      capabilityToken: mismatchedRequest.token,
      operations: ['SCAN_TRANSITS'],
      fromUtc: FROM,
      toUtc: TO,
      params: { stepDays: 30 },
    };
    const verified = verifyTimingScanCapability(mismatchedRequest.token, CAPABILITY_CONFIG, SERVICE_NOW);
    expect(() => parseTimingScanRequest(request, verified)).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN_OPERATION' }),
    );
  });

  it('consumes jti once and returns 409 on reuse', async () => {
    const issued = makeCapability();
    const store = new InMemoryAtomicReplayStore();
    await expect(consumeTimingCapabilityOnce(issued.claims, store)).resolves.toBeUndefined();
    await expect(consumeTimingCapabilityOnce(issued.claims, store))
      .rejects.toMatchObject({ status: 409, code: 'CAPABILITY_ALREADY_CONSUMED' });
  });

  it('accepts only request operations and UTC interval inside the capability', () => {
    const issued = makeCapability();
    const claims = verifyTimingScanCapability(issued.token, CAPABILITY_CONFIG, SERVICE_NOW);

    const parsed = parseTimingScanRequest({
      contractVersion: '1.0',
      requestId: REQUEST_ID,
      capabilityToken: issued.token,
      operations: ['SCAN_TRANSITS', 'DASHA_WINDOWS'],
      fromUtc: FROM,
      toUtc: TO,
      params: { stepDays: 30, dashaLevel: 'ANTARDASHA' },
    }, claims);
    expect(parsed.params.stepDays).toBe(30);
    expect(parsed.fromUtc.toISOString()).toBe(FROM);
    expect(parsed.toUtc.toISOString()).toBe(TO);

    expect(() => parseTimingScanRequest({
      contractVersion: '1.0',
      requestId: REQUEST_ID,
      capabilityToken: issued.token,
      operations: ['RANK_DOMAIN_WINDOWS'],
      fromUtc: FROM,
      toUtc: TO,
      params: { domain: 'career' },
    }, claims)).toThrow(expect.objectContaining({ code: 'FORBIDDEN_OPERATION' }));

    expect(() => parseTimingScanRequest({
      contractVersion: '1.0',
      requestId: REQUEST_ID,
      capabilityToken: issued.token,
      operations: ['SCAN_TRANSITS'],
      fromUtc: '2026-12-05T00:00:00.000Z',
      toUtc: '2028-12-06T00:00:00.000Z',
      params: { stepDays: 30 },
    }, claims)).toThrow(expect.objectContaining({ code: 'SCAN_HORIZON_EXCEEDED' }));
  });

  it('returns the exact sampling formula and rejects the documented boundaries', () => {
    const start = new Date('2026-12-05T00:00:00.000Z');
    const check = (days: number, stepDays: number) =>
      calculateTimingScanSampleBudget(
        start,
        new Date(start.getTime() + days * 86400000),
        stepDays,
      );

    expect(check(119, 1)).toMatchObject({ horizonDays: 119, expectedSamples: 120, minStepDays: 1 });
    expect(() => check(120, 1)).toThrow(
      expect.objectContaining({ code: 'EXCESSIVE_SAMPLING_REQUESTED', details: { minStepDays: 2, expectedSamples: 121 } }),
    );
    expect(check(120, 2).expectedSamples).toBe(61);
    expect(() => check(239, 1)).toThrow(
      expect.objectContaining({ code: 'EXCESSIVE_SAMPLING_REQUESTED', details: { minStepDays: 2, expectedSamples: 240 } }),
    );
    expect(check(239, 2).expectedSamples).toBe(120);
    expect(() => check(240, 2)).toThrow(
      expect.objectContaining({ code: 'EXCESSIVE_SAMPLING_REQUESTED', details: { minStepDays: 3, expectedSamples: 121 } }),
    );
    expect(check(240, 3).expectedSamples).toBe(81);
    expect(() => check(1825, 15)).toThrow(
      expect.objectContaining({ code: 'EXCESSIVE_SAMPLING_REQUESTED', details: { minStepDays: 16, expectedSamples: 122 } }),
    );
    expect(check(1825, 16).expectedSamples).toBe(115);
    expect(() => check(1826, 30)).toThrow(
      expect.objectContaining({ code: 'SCAN_HORIZON_EXCEEDED' }),
    );
    expect(() => check(30, 0)).toThrow(TimingScanValidationError);
    expect(() => check(30, 1.5)).toThrow(TimingScanValidationError);
    expect(() => check(30, 91)).toThrow(TimingScanValidationError);
  });
});

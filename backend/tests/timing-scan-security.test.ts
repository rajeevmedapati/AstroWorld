import { beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  computeCanonicalChart,
  TEST_BENCHMARK_PROFILE,
} from '../../shared/index.ts';
import { createInternalTimingScanRouter } from '../src/routes/internalTimingScanRoutes.ts';
import {
  createInternalServiceSignature,
  parseInternalServiceAuthConfig,
  verifyInternalServiceRequest,
  type InternalServiceAuthInput,
} from '../src/services/internal/internalServiceAuth.ts';
import { InMemoryAtomicReplayStore } from '../src/services/internal/atomicReplayStore.ts';
import {
  issueTimingScanCapability,
  parseCapabilitySigningConfig,
  type TimingScanOperation,
} from '../src/services/internal/timingScanCapability.ts';

const NOW = 1_798_465_200;
const AUTH_SECRET = 'timing-route-hmac-secret-'.padEnd(48, 'x');
const CAP_SECRET = 'timing-route-capability-secret-'.padEnd(48, 'y');
const USER_ID = 'b1b6d7e4-5c67-4a4e-8ef3-1b4fb2a44201';
const CHART_ID = 'a6d3099b-0f0b-4e36-9d90-7ab2ce8b4d21';
const REQUEST_ID = '7f2f3bf8-a2e6-4ff5-85cc-6ca4626b9444';
const FROM = '2026-12-05T00:00:00.000Z';
const TO = '2027-01-05T00:00:00.000Z';

const authConfig = parseInternalServiceAuthConfig(
  JSON.stringify({ active: AUTH_SECRET }),
  'active',
);
const capabilityConfig = parseCapabilitySigningConfig(
  JSON.stringify({ active: CAP_SECRET }),
  'active',
);

function makeApp(input: {
  loadOwnedChartContext?: (
    userId: string,
    chartId: string,
    evaluationDateUtc: Date,
  ) => Promise<{ chartId: string; context: ReturnType<typeof computeCanonicalChart> } | null>;
  replayStore?: InMemoryAtomicReplayStore;
} = {}) {
  const store = input.replayStore ?? new InMemoryAtomicReplayStore();
  const context = computeCanonicalChart(
    TEST_BENCHMARK_PROFILE,
    new Date(TO),
  );
  const loadOwnedChartContext = input.loadOwnedChartContext ?? vi.fn(async () => ({
    chartId: CHART_ID,
    context,
  }));
  const capturedAuthInputs: InternalServiceAuthInput[] = [];
  const app = express();
  app.use('/internal/v1/engine/timing-scan', createInternalTimingScanRouter({
    loadInternalAuthConfig: () => authConfig,
    loadCapabilityConfig: () => capabilityConfig,
    getReplayStore: () => store,
    verifyServiceRequest: async (authInput) => {
      capturedAuthInputs.push(authInput);
      return verifyInternalServiceRequest(authInput);
    },
    loadOwnedChartContext,
    nowEpochSeconds: () => NOW,
  }));
  return { app, store, context, loadOwnedChartContext, capturedAuthInputs };
}

function makeRequest(input: {
  operations?: TimingScanOperation[];
  params?: Record<string, unknown>;
  fromUtc?: string;
  toUtc?: string;
  requestId?: string;
  userId?: string;
  chartId?: string;
  nonce?: string;
} = {}) {
  const requestId = input.requestId ?? REQUEST_ID;
  const allowedOperations = input.operations ?? ['DASHA_WINDOWS'];
  const issued = issueTimingScanCapability({
    sub: input.userId ?? USER_ID,
    chartId: input.chartId ?? CHART_ID,
    requestId,
    allowedOperations,
    allowedFromUtc: FROM,
    allowedToUtc: TO,
    config: capabilityConfig,
    nowEpochSeconds: NOW,
  });
  const body = {
    contractVersion: '1.0',
    requestId,
    capabilityToken: issued.token,
    operations: allowedOperations,
    fromUtc: input.fromUtc ?? FROM,
    toUtc: input.toUtc ?? TO,
    params: input.params ?? { dashaLevel: 'ANTARDASHA' },
  };
  const rawBody = Buffer.from(JSON.stringify(body), 'utf8');
  const headers = createInternalServiceSignature({
    method: 'POST',
    exactPath: '/internal/v1/engine/timing-scan',
    serviceId: 'astroworld-ai',
    rawBodyBytes: rawBody,
    config: authConfig,
    nowEpochSeconds: NOW,
    nonce: input.nonce,
  });
  return { body, rawBody, headers, capability: issued };
}

describe('private timing scan endpoint security', () => {
  it('verifies raw bytes, consumes the capability once, loads the bound owner/chart, and returns minimized output', async () => {
    const loader = vi.fn(async () => ({
      chartId: CHART_ID,
      context: computeCanonicalChart(TEST_BENCHMARK_PROFILE, new Date(TO)),
    }));
    const { app, capturedAuthInputs } = makeApp({ loadOwnedChartContext: loader });
    const payload = makeRequest();

    const response = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .set(payload.headers)
      .send(payload.rawBody.toString('utf8'));

    expect(capturedAuthInputs).toHaveLength(1);
    expect(capturedAuthInputs[0].exactUrl).toBe('/internal/v1/engine/timing-scan');
    expect(Buffer.compare(Buffer.from(capturedAuthInputs[0].rawBodyBytes), payload.rawBody)).toBe(0);
    const receivedHeaders = capturedAuthInputs[0].headers;
    const regenerated = createInternalServiceSignature({
      method: capturedAuthInputs[0].method,
      exactPath: capturedAuthInputs[0].exactUrl,
      serviceId: receivedHeaders['x-service-id'] as 'astroworld-ai',
      rawBodyBytes: capturedAuthInputs[0].rawBodyBytes,
      config: authConfig,
      nowEpochSeconds: Number(receivedHeaders['x-timestamp']),
      nonce: receivedHeaders['x-nonce'] as string,
    });
    expect(regenerated['X-Signature']).toBe(payload.headers['X-Signature']);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      contractVersion: '1.0',
      requestId: REQUEST_ID,
      chartRefId: CHART_ID,
      fromUtc: FROM,
      toUtc: TO,
    });
    expect(Array.isArray(response.body.results.DASHA_WINDOWS)).toBe(true);
    expect(response.body.calculationManifest).not.toHaveProperty('observerLatitude');
    expect(response.body.calculationManifest).not.toHaveProperty('timezoneIana');
    expect(JSON.stringify(response.body)).not.toContain(TEST_BENCHMARK_PROFILE.name);
    expect(JSON.stringify(response.body)).not.toContain(TEST_BENCHMARK_PROFILE.timezone);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith(USER_ID, CHART_ID, new Date(TO));
  });

  it('rejects a body tamper before loading any chart', async () => {
    const loader = vi.fn(async () => null);
    const { app } = makeApp({ loadOwnedChartContext: loader });
    const payload = makeRequest();

    const tamperedBody = Buffer.from(
      payload.rawBody.toString('utf8').replace('"contractVersion":"1.0"', '"contractVersion":"1.0","x":1'),
      'utf8',
    );
    const response = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .set(payload.headers)
      .send(tamperedBody.toString('utf8'));

    expect(response.status).toBe(401);
    expect(response.body.errorCode).toBe('UNAUTHORIZED_SERVICE');
    expect(loader).not.toHaveBeenCalled();
  });

  it('rejects a missing browser-independent JSON content type and oversized bodies', async () => {
    const { app } = makeApp();
    const noJson = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'text/plain')
      .send('{}');
    expect(noJson.status).toBe(400);
    expect(noJson.body.errorCode).toBe('VALIDATION_ERROR');

    const oversized = Buffer.alloc(65 * 1024, 32);
    const tooLarge = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .send(oversized);
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.errorCode).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects browser-origin requests even if they carry a valid HMAC', async () => {
    const { app } = makeApp();
    const payload = makeRequest();
    const response = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .set('Origin', 'https://astroworld.example')
      .set(payload.headers)
      .send(payload.rawBody.toString('utf8'));
    expect(response.status).toBe(403);
    expect(response.body.errorCode).toBe('FORBIDDEN_OPERATION');
  });

  it('rejects query strings before capability parsing', async () => {
    const loader = vi.fn(async () => null);
    const { app } = makeApp({ loadOwnedChartContext: loader });
    const payload = makeRequest();
    const response = await request(app)
      .post('/internal/v1/engine/timing-scan?debug=true')
      .set('Content-Type', 'application/json')
      .set(payload.headers)
      .send(payload.rawBody.toString('utf8'));
    expect(response.status).toBe(400);
    expect(response.body.errorCode).toBe('VALIDATION_ERROR');
    expect(loader).not.toHaveBeenCalled();
  });

  it('returns 404 when the chart loader confirms no row owned by the signed user', async () => {
    const loader = vi.fn(async () => null);
    const { app } = makeApp({ loadOwnedChartContext: loader });
    const payload = makeRequest();
    const response = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .set(payload.headers)
      .send(payload.rawBody.toString('utf8'));
    expect(response.status).toBe(404);
    expect(response.body.errorCode).toBe('CHART_NOT_FOUND');
    expect(loader).toHaveBeenCalledWith(USER_ID, CHART_ID, new Date(TO));
  });

  it('rejects a reused capability jti even with a fresh service nonce', async () => {
    const { app } = makeApp();
    const payload = makeRequest();
    const first = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .set(payload.headers)
      .send(payload.rawBody.toString('utf8'));
    expect(first.status).toBe(200);

    const replayHeaders = createInternalServiceSignature({
      method: 'POST',
      exactPath: '/internal/v1/engine/timing-scan',
      serviceId: 'astroworld-ai',
      rawBodyBytes: payload.rawBody,
      config: authConfig,
      nowEpochSeconds: NOW,
    });
    const second = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .set(replayHeaders)
      .send(payload.rawBody.toString('utf8'));
    expect(second.status).toBe(409);
    expect(second.body.errorCode).toBe('CAPABILITY_ALREADY_CONSUMED');
  });

  it('rejects operation escalation outside the signed capability', async () => {
    const { app } = makeApp();
    const payload = makeRequest({ operations: ['DASHA_WINDOWS'] });
    const maliciousBody = {
      ...payload.body,
      operations: ['SCAN_TRANSITS'],
      params: { stepDays: 30 },
    };
    const rawBody = Buffer.from(JSON.stringify(maliciousBody), 'utf8');
    const headers = createInternalServiceSignature({
      method: 'POST',
      exactPath: '/internal/v1/engine/timing-scan',
      serviceId: 'astroworld-ai',
      rawBodyBytes: rawBody,
      config: authConfig,
      nowEpochSeconds: NOW,
    });
    const response = await request(app)
      .post('/internal/v1/engine/timing-scan')
      .set('Content-Type', 'application/json')
      .set(headers)
      .send(rawBody.toString('utf8'));
    expect(response.status, JSON.stringify(response.body)).toBe(403);
    expect(response.body.errorCode).toBe('FORBIDDEN_OPERATION');
  });
});

import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../src/server.ts';

describe('AstroWorld Core API Endpoints', () => {
  it('GET /api/health returns 200 with ok status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.time).toBeDefined();
  });

  it('GET /api/health/live returns liveness status', async () => {
    const res = await request(app).get('/api/health/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.uptimeSeconds).toBeDefined();
  });

  it('GET /api/health/ready returns core readiness structure', async () => {
    const res = await request(app).get('/api/health/ready');
    expect([200, 503]).toContain(res.status);
    expect(res.body.checks).toBeDefined();
    expect(res.body.checks.astrologyEngineOperational).toBe(true);
  });

  it('GET /api/astrology/default requires authentication', async () => {
    const res = await request(app).get('/api/astrology/default');
    expect(res.status).toBe(401);
  });

  it('POST /api/astrology/compute enforces CSRF/authentication protection', async () => {
    const res = await request(app).post('/api/astrology/compute').send({});
    expect([401, 403]).toContain(res.status);
  });

  it('GET /api/geo/timezone validates latitude and longitude', async () => {
    const res = await request(app).get('/api/geo/timezone').query({ latitude: 999, longitude: 0 });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});

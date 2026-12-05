import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { DEFAULT_BIRTH_PROFILE } from '../../shared/index.ts';

const { computeChartMock } = vi.hoisted(() => ({
  computeChartMock: vi.fn(),
}));

vi.mock('../src/middleware/authMiddleware.ts', () => ({
  authenticateRequest: (
    _req: unknown,
    _res: unknown,
    next: (error?: unknown) => void,
  ) => next(),
}));

vi.mock('../src/services/ephemeris/providerRuntime.ts', () => ({
  computeCanonicalChartWithConfiguredEphemeris: computeChartMock,
}));

import { astrologyRouter } from '../src/routes/astrologyRoutes.ts';
import { parseAstrologyComputeRequest } from '../src/validation/astrologyComputeRequest.ts';

const app = express();
app.use(express.json());
app.use('/api/astrology', astrologyRouter);

const validProfile = {
  name: 'Test Chart',
  year: 2000,
  month: 2,
  day: 29,
  hour: 12,
  minute: 30,
  latitude: 17.0,
  longitude: 81.78,
  timezone: 'Asia/Kolkata',
  cityName: 'Anaparthy',
  gender: 'female',
};

const validEvaluationDate = '2026-12-05T12:34:56.789+05:30';
const expectedEvaluationIso = '2026-12-05T07:04:56.789Z';

describe('parseAstrologyComputeRequest', () => {
  it.each([null, 'not-an-object', 42])('rejects non-object parser input (%s)', (value) => {
    const result = parseAstrologyComputeRequest(value);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues).toContainEqual({
        path: 'body',
        code: 'INVALID_OBJECT',
      });
    }
  });
});

describe('POST /api/astrology/compute validation boundary', () => {
  beforeEach(() => {
    computeChartMock.mockReset();
    computeChartMock.mockResolvedValue({ marker: 'server-calculated-chart' });
  });

  it('rejects a missing profile instead of silently using the demo profile', async () => {
    const response = await request(app)
      .post('/api/astrology/compute')
      .send({ evaluationDate: validEvaluationDate });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('VALIDATION_ERROR');
    expect(response.body.issues).toContainEqual({
      path: 'profile',
      code: 'REQUIRED',
    });
    expect(computeChartMock).not.toHaveBeenCalled();
  });

  it.each([
    ['array body', []],
    ['null profile', { profile: null }],
    ['array profile', { profile: [] }],
    ['unknown root field', { profile: validProfile, userId: 'attacker-id' }],
    ['client-supplied chart field', { profile: validProfile, chart: { planets: [] } }],
    ['unknown profile field', { profile: { ...validProfile, userId: 'attacker-id' } }],
  ])('rejects %s with a stable 400 response', async (_label, body) => {
    const response = await request(app)
      .post('/api/astrology/compute')
      .set('Content-Type', 'application/json')
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error).toBe('VALIDATION_ERROR');
    expect(response.body.message).toBe('The chart computation request is invalid.');
    expect(computeChartMock).not.toHaveBeenCalled();
  });

  it.each([
    ['blank name', { ...validProfile, name: '   ' }],
    ['non-string name', { ...validProfile, name: 123 }],
    ['string year', { ...validProfile, year: '2000' }],
    ['year below supported range', { ...validProfile, year: 0 }],
    ['month outside 1–12', { ...validProfile, month: 13 }],
    ['non-leap February 29', { ...validProfile, year: 1900, day: 29 }],
    ['hour outside 0–23', { ...validProfile, hour: 24 }],
    ['minute outside 0–59', { ...validProfile, minute: 60 }],
    ['second outside 0–59', { ...validProfile, second: 60 }],
    ['latitude outside -90–90', { ...validProfile, latitude: 90.01 }],
    ['longitude outside -180–180', { ...validProfile, longitude: -180.01 }],
    ['infinite latitude', { ...validProfile, latitude: Number.POSITIVE_INFINITY }],
    ['invalid timezone', { ...validProfile, timezone: 'Mars/Olympus_Mons' }],
    ['unsupported gender', { ...validProfile, gender: 'unknown' }],
    ['blank city name', { ...validProfile, cityName: ' ' }],
  ])('rejects profile with %s before calculation', async (_label, profile) => {
    const response = await request(app)
      .post('/api/astrology/compute')
      .send({ profile, evaluationDate: validEvaluationDate });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.issues)).toBe(true);
    expect(computeChartMock).not.toHaveBeenCalled();
  });

  it.each([
    ['date without time', '2026-12-05'],
    ['timestamp without timezone', '2026-12-05T12:34:56'],
    ['nonexistent calendar day', '2026-02-30T12:34:56Z'],
    ['hour outside range', '2026-12-05T24:00:00Z'],
    ['offset greater than fourteen hours', '2026-12-05T12:00:00+15:00'],
    ['offset with invalid minutes', '2026-12-05T12:00:00+05:90'],
    ['precision beyond milliseconds', '2026-12-05T12:34:56.1234Z'],
    ['numeric timestamp', 1796472000000],
  ])('rejects evaluationDate %s', async (_label, evaluationDate) => {
    const response = await request(app)
      .post('/api/astrology/compute')
      .send({ profile: validProfile, evaluationDate });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('VALIDATION_ERROR');
    expect(response.body.issues).toContainEqual({
      path: 'evaluationDate',
      code: 'INVALID_TIMESTAMP',
    });
    expect(computeChartMock).not.toHaveBeenCalled();
  });

  it('passes a validated profile and the exact timestamp instant to the server engine', async () => {
    const response = await request(app)
      .post('/api/astrology/compute')
      .send({ profile: validProfile, evaluationDate: validEvaluationDate });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      chart: { marker: 'server-calculated-chart' },
    });
    expect(computeChartMock).toHaveBeenCalledTimes(1);
    expect(computeChartMock).toHaveBeenCalledWith(
      {
        ...validProfile,
      },
      new Date(expectedEvaluationIso),
    );
  });

  it('uses the server clock only when evaluationDate is omitted', async () => {
    const beforeRequest = Date.now();
    const response = await request(app)
      .post('/api/astrology/compute')
      .send({ profile: validProfile });
    const afterRequest = Date.now();

    expect(response.status).toBe(200);
    expect(computeChartMock).toHaveBeenCalledTimes(1);
    const [, evaluationDate] = computeChartMock.mock.calls[0] as [unknown, Date];
    expect(evaluationDate).toBeInstanceOf(Date);
    expect(evaluationDate.getTime()).toBeGreaterThanOrEqual(beforeRequest);
    expect(evaluationDate.getTime()).toBeLessThanOrEqual(afterRequest);
  });

  it('does not expose internal calculation exceptions', async () => {
    computeChartMock.mockRejectedValueOnce(new Error('private ephemeris path details'));

    const response = await request(app)
      .post('/api/astrology/compute')
      .send({ profile: validProfile, evaluationDate: validEvaluationDate });

    expect(response.status).toBe(500);
    expect(response.body.error).toBe('CALCULATION_FAILED');
    expect(JSON.stringify(response.body)).not.toContain('private ephemeris path details');
  });

  it('preserves the explicit default benchmark endpoint', async () => {
    const response = await request(app).get('/api/astrology/default');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.profile).toEqual(DEFAULT_BIRTH_PROFILE);
    expect(computeChartMock).toHaveBeenCalledTimes(1);
    expect(computeChartMock).toHaveBeenCalledWith(DEFAULT_BIRTH_PROFILE);
  });
});

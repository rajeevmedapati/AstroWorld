import { Router, Request, Response } from 'express';
import { DEFAULT_BIRTH_PROFILE } from '../../../shared/index.ts';
import { parseAstrologyComputeRequest } from '../validation/astrologyComputeRequest.ts';
import { computeCanonicalChartWithConfiguredEphemeris } from '../services/ephemeris/providerRuntime.ts';
import { authenticateRequest } from '../middleware/authMiddleware.ts';

export const astrologyRouter = Router();

astrologyRouter.use(authenticateRequest);

// Compute a user-supplied chart using the server-authoritative TypeScript engine.
astrologyRouter.post('/compute', async (req: Request, res: Response) => {
  const parsed = parseAstrologyComputeRequest(req.body);
  if (!parsed.ok) {
    return res.status(400).json({
      success: false,
      error: 'VALIDATION_ERROR',
      message: 'The chart computation request is invalid.',
      issues: parsed.issues,
    });
  }

  try {
    const chart = await computeCanonicalChartWithConfiguredEphemeris(
      parsed.profile,
      parsed.evaluationDate,
    );
    return res.json({ success: true, chart });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    console.error('[Astrology Compute] calculation failed:', errorName);
    return res.status(500).json({
      success: false,
      error: 'CALCULATION_FAILED',
      message: 'Unable to calculate the requested chart.',
    });
  }
});

// Canonical Default Benchmark Profile API.
// This explicit route remains separate from user-supplied POST requests.
astrologyRouter.get('/default', async (_req: Request, res: Response) => {
  try {
    const chart = await computeCanonicalChartWithConfiguredEphemeris(DEFAULT_BIRTH_PROFILE);
    return res.json({
      success: true,
      profile: DEFAULT_BIRTH_PROFILE,
      chart,
    });
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    console.error('[Astrology Default] benchmark calculation failed:', errorName);
    return res.status(500).json({
      success: false,
      error: 'CALCULATION_FAILED',
      message: 'Unable to calculate the benchmark chart.',
    });
  }
});

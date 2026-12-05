/**
 * ASTROWORLD — Backend API Server
 * Production-ready Express API with isolated routes for Auth, Charts, Geocoding, and Astrology.
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();


import express, { Request, Response } from 'express';
import { authRouter } from './routes/authRoutes.ts';
import { chartRouter } from './routes/chartRoutes.ts';
import { geoRouter } from './routes/geoRoutes.ts';
import { astrologyRouter } from './routes/astrologyRoutes.ts';
import { createInternalTimingScanRouter } from './routes/internalTimingScanRoutes.ts';
import { supabase, isSupabaseConfigured } from './services/supabaseService.ts';
import { isAllowedRequestOrigin, isDeployedEnvironment } from './utils/originAllowlist.ts';

export const app = express();
const PORT = Number(process.env.PORT) || 3000;
app.set('trust proxy', 1);

const configuredOrigins = (process.env.CORS_ORIGINS || process.env.PUBLIC_WEB_ORIGIN || process.env.APP_URL || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const devPort3000Origins = ['http://localhost:3000', 'http://127.0.0.1:3000'];
const allowedOrigins = new Set([
  ...configuredOrigins,
  ...(process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging'
    ? []
    : (['http://localhost:5173', 'http://127.0.0.1:5173'] as string[]).concat(devPort3000Origins)),
]);

// Production Security Headers & CORS Middleware
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = req.headers.host;
  const isSameOrigin = Boolean(
    origin && host && !isDeployedEnvironment() && (origin === `http://${host}` || origin === `https://${host}`)
  );
  const isAllowedOrigin = Boolean(origin && (allowedOrigins.has(origin) || isSameOrigin || isAllowedRequestOrigin(origin, host)));
  const unsafeMethod = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());

  // CORS controls browser reads; Origin enforcement also blocks cross-site
  // state-changing requests that could otherwise ride cookie credentials.
  if (origin && unsafeMethod && !isAllowedOrigin) {
    res.status(403).json({ success: false, error: 'Origin not allowed.' });
    return;
  }
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('X-Frame-Options', 'SAMEORIGIN');
  res.header('X-XSS-Protection', '1; mode=block');
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  if (process.env.NODE_ENV === 'staging' || process.env.NODE_ENV === 'production') {
    res.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (origin && isAllowedOrigin) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Vary', 'Origin');
  } else if (origin && req.method === 'OPTIONS') {
    res.status(403).json({ success: false, error: 'Origin not allowed.' });
    return;
  }

  res.header('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,OPTIONS');
  res.header(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, Content-Length, X-Requested-With, X-Idempotency-Key, X-CSRF-Token'
  );
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
  } else {
    next();
  }
});

// Internal timing service accepts raw JSON bytes for HMAC verification before parsing.
app.use('/internal/v1/engine/timing-scan', createInternalTimingScanRouter());

// Public API JSON parsing runs only after the raw-body internal endpoint is mounted.
app.use(express.json({ limit: '1mb' }));

// Mount Modular API Routers
app.use('/api/auth', authRouter);
app.use('/api/user/charts', chartRouter);
app.use('/api/geo', geoRouter);
app.use('/api/astrology', astrologyRouter);

async function probeSupabaseDatabase(timeoutMs = 1500): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  try {
    const queryPromise = supabase.from('profiles').select('id').limit(1);
    const timeoutPromise = new Promise<{ error: { message: string } }>((resolve) =>
      setTimeout(() => resolve({ error: { message: 'probe timeout' } }), timeoutMs),
    );
    const { error } = await Promise.race([queryPromise, timeoutPromise]);
    if (!error) return true;
    return Boolean(error.message?.includes('permission denied'));
  } catch {
    return false;
  }
}

// Health check endpoints
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.get('/api/health/live', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
});

app.get('/api/health/ready', async (_req: Request, res: Response) => {
  const astrologyEngineOperational = true;
  const databaseConfigured = isSupabaseConfigured ? await probeSupabaseDatabase() : false;
  const corsConfigured =
    !isDeployedEnvironment() ||
    Boolean((process.env.CORS_ORIGINS || process.env.PUBLIC_WEB_ORIGIN || process.env.APP_URL || '').trim());

  const allReady = astrologyEngineOperational && databaseConfigured && corsConfigured;
  const statusCode = allReady ? 200 : 503;

  res.status(statusCode).json({
    status: allReady ? 'ready' : 'degraded',
    checks: {
      astrologyEngineOperational,
      databaseConfigured,
      corsConfigured,
    },
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    version: '1.0.0',
  });
});

// Database & Supabase connection health check
app.get('/api/health/db', async (_req: Request, res: Response) => {
  const start = Date.now();
  if (!isSupabaseConfigured) {
    res.status(200).json({
      status: 'not_configured',
      configured: false,
      message: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set.',
      latencyMs: 0,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  try {
    const { error } = await supabase.from('profiles').select('id').limit(1);
    const latencyMs = Date.now() - start;

    if (error && !error.message.includes('permission denied')) {
      res.status(503).json({
        status: 'error',
        configured: true,
        error: error.message,
        latencyMs,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.status(200).json({
      status: 'connected',
      configured: true,
      latencyMs,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(503).json({
      status: 'unreachable',
      configured: true,
      error: err?.message || 'Failed to connect to Supabase database',
      latencyMs: Date.now() - start,
      timestamp: new Date().toISOString(),
    });
  }
});

export async function startBackendServer(port: number = PORT) {
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`[ASTROWORLD BACKEND] Server running live on port ${port}`);
  });

  if (!isDeployedEnvironment()) {
    try {
      const frontendDir = path.resolve(__dirname, '../../frontend');
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        root: frontendDir,
        configFile: path.resolve(frontendDir, 'vite.config.ts'),
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      console.log('[ASTROWORLD FRONTEND] Vite development middleware attached.');
    } catch (err: any) {
      console.log('[Backend Server] Running API standalone mode:', err?.message || err);
    }
  } else {
    const distPath = path.resolve(__dirname, '../../frontend/dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  return server;
}

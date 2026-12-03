/**
 * ASTROWORLD — Shared Origin Allowlist & Deployment Environment Helper
 *
 * Centralizes origin validation for CORS and OAuth redirect targets, and ensures
 * staging deployments enforce the same security posture as production.
 */

const DEV_LOCAL_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

export function isDeployedEnvironment(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging';
}

export function normalizeOriginCandidate(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(): Set<string> {
  const configured = (process.env.CORS_ORIGINS || process.env.PUBLIC_WEB_ORIGIN || process.env.APP_URL || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return new Set([
    ...configured,
    ...(isDeployedEnvironment() ? [] : DEV_LOCAL_ORIGINS),
  ]);
}

export function isAllowedRequestOrigin(origin: string | undefined, host?: string): boolean {
  if (!origin) return false;
  const allowed = getAllowedOrigins();
  if (allowed.has(origin)) return true;

  // Allow exact same-origin requests in non-deployed environments or when explicitly matching host
  if (!isDeployedEnvironment() && host && (origin === `http://${host}` || origin === `https://${host}`)) {
    return true;
  }
  if (host && configuredOriginMatchesHost(allowed, origin, host)) {
    return true;
  }
  return false;
}

function configuredOriginMatchesHost(allowed: Set<string>, origin: string, host: string): boolean {
  if (allowed.size === 0 && !isDeployedEnvironment()) {
    return origin === `http://${host}` || origin === `https://${host}`;
  }
  return origin === `https://${host}` || (!isDeployedEnvironment() && origin === `http://${host}`);
}

/**
 * Resolves a safe client redirect origin for OAuth initiation/callback flows.
 * Rejects unallowlisted third-party origins to prevent open redirects and token leakage.
 */
export function resolveSafeClientOrigin(
  candidates: Array<string | undefined | null>,
  host?: string,
): string {
  const allowed = getAllowedOrigins();

  for (const candidate of candidates) {
    const normalized = normalizeOriginCandidate(candidate);
    if (!normalized) continue;
    if (allowed.has(normalized)) return normalized;
    if (!isDeployedEnvironment() && host && (normalized === `http://${host}` || normalized === `https://${host}`)) {
      return normalized;
    }
  }

  const configuredFallback =
    normalizeOriginCandidate(process.env.APP_URL) ||
    normalizeOriginCandidate(process.env.PUBLIC_WEB_ORIGIN) ||
    Array.from(allowed)[0];

  if (configuredFallback) return configuredFallback;
  return isDeployedEnvironment() ? 'https://localhost' : 'http://localhost:5173';
}

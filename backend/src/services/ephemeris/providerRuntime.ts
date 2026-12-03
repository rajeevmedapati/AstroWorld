/**
 * ASTROWORLD — Runtime Ephemeris Provider Selection
 *
 * Phase 5B makes ephemeris selection explicit at the backend canonical-chart
 * boundary. The browser/shared engine remains on its validated Astronomy
 * Engine fallback unless a backend provider snapshot is injected.
 *
 * Configure with:
 *   ASTROWORLD_EPHEMERIS_PROVIDER=astronomy-engine
 *   ASTROWORLD_EPHEMERIS_PROVIDER=swiss-ephemeris
 *
 * The default is astronomy-engine. Swiss remains opt-in because its native
 * dependency is optional and carries a separate AGPL-3.0 deployment decision.
 */

import {
  astronomyEngineEphemerisProvider,
  birthProfileToUtcDate,
  computeCanonicalChart,
  parseEphemerisSource,
} from '../../../../shared/index.ts';
import type {
  BirthProfile,
  SiderealEphemerisProvider,
  EphemerisSource,
} from '../../../../shared/index.ts';
import { createSwissEphemerisProvider } from './swissEphemerisAdapter.ts';

let initializedConfiguredProvider: SiderealEphemerisProvider | null = null;
let initializedConfiguredSource: EphemerisSource | null = null;
let initializedConfiguredPromise: Promise<SiderealEphemerisProvider> | null = null;

function swissEphemerisProvider(): SiderealEphemerisProvider {
  let delegate: SiderealEphemerisProvider | null = null;

  return {
    source: 'swiss-ephemeris',
    model: 'Swiss Ephemeris / Lahiri sidereal / apparent geocentric ecliptic longitude',
    async initialize() {
      if (process.env.NODE_ENV === 'production') {
        const licenseMode = process.env.ASTROWORLD_SWISS_LICENSE_MODE;
        if (licenseMode !== 'AGPL_OPEN_SOURCE' && licenseMode !== 'COMMERCIAL_LICENSE') {
          throw new Error(
            'Swiss Ephemeris (AGPL-3.0) requires ASTROWORLD_SWISS_LICENSE_MODE to be explicitly declared ("AGPL_OPEN_SOURCE" or "COMMERCIAL_LICENSE") in production.'
          );
        }
      }
      delegate ??= await createSwissEphemerisProvider();
    },
    getAyanamsa(dateUtc) {
      if (!delegate) throw new Error('Swiss Ephemeris provider is not initialized.');
      return delegate.getAyanamsa(dateUtc);
    },
    getPlanetaryPositions(dateUtc) {
      if (!delegate) throw new Error('Swiss Ephemeris provider is not initialized.');
      return delegate.getPlanetaryPositions(dateUtc);
    },
    getSnapshot(dateUtc, location) {
      if (!delegate) throw new Error('Swiss Ephemeris provider is not initialized.');
      return delegate.getSnapshot(dateUtc, location);
    },
    getHorizonEvent(startDateUtc, body, event, location) {
      if (!delegate) throw new Error('Swiss Ephemeris provider is not initialized.');
      return delegate.getHorizonEvent(startDateUtc, body, event, location);
    },
  };
}

export function getConfiguredEphemerisSource(
  value: string | undefined = process.env.ASTROWORLD_EPHEMERIS_PROVIDER,
): EphemerisSource {
  return parseEphemerisSource(value);
}

export function getConfiguredEphemerisProvider(): SiderealEphemerisProvider {
  const source = getConfiguredEphemerisSource();

  if (source === 'swiss-ephemeris') {
    return swissEphemerisProvider();
  }

  return astronomyEngineEphemerisProvider;
}

/**
 * Canonical backend chart path with an explicit runtime astronomical source.
 *
 * Phase 5C initializes the selected provider before the canonical chart path
 * consumes its temporal planetary and horizon-event primitives. Downstream rule
 * engines continue to consume canonical D1 facts.
 */
export async function getInitializedConfiguredEphemerisProvider(): Promise<SiderealEphemerisProvider> {
  const source = getConfiguredEphemerisSource();

  if (
    initializedConfiguredProvider &&
    initializedConfiguredSource === source &&
    !initializedConfiguredPromise
  ) {
    return initializedConfiguredProvider;
  }

  if (
    initializedConfiguredPromise &&
    initializedConfiguredSource === source
  ) {
    return initializedConfiguredPromise;
  }

  initializedConfiguredSource = source;
  initializedConfiguredPromise = (async () => {
    const provider = getConfiguredEphemerisProvider();
    if (provider.initialize) await provider.initialize();
    initializedConfiguredProvider = provider;
    return provider;
  })();

  try {
    return await initializedConfiguredPromise;
  } finally {
    initializedConfiguredPromise = null;
  }
}

export function resetConfiguredEphemerisProviderCache(): void {
  initializedConfiguredProvider = null;
  initializedConfiguredSource = null;
  initializedConfiguredPromise = null;
}

export async function computeCanonicalChartWithConfiguredEphemeris(
  profile: BirthProfile,
  evaluationDateUtc: Date = new Date(),
) {
  const provider = await getInitializedConfiguredEphemerisProvider();
  const birthUtcDate = birthProfileToUtcDate(profile);
  let snapshot;
  try {
    snapshot = await provider.getSnapshot(birthUtcDate, {
      latitude: profile.latitude,
      longitude: profile.longitude,
    });
  } catch (error: any) {
    throw new Error(
      `Ephemeris provider "${provider.source}" failed: ${error?.message || String(error)}`,
    );
  }

  if (snapshot.source !== provider.source) {
    throw new Error(
      `Ephemeris provider mismatch: selected "${provider.source}" but received "${snapshot.source}".`,
    );
  }
  if (snapshot.planets.length !== 9) {
    throw new Error(
      `Ephemeris provider "${provider.source}" returned ${snapshot.planets.length} planetary entries; expected 9.`,
    );
  }
  if (snapshot.calculationDateUtc !== birthUtcDate.toISOString()) {
    throw new Error(
      `Ephemeris provider "${provider.source}" returned a snapshot for ${snapshot.calculationDateUtc} instead of ${birthUtcDate.toISOString()}.`,
    );
  }
  return computeCanonicalChart(profile, evaluationDateUtc, snapshot, provider, birthUtcDate);
}

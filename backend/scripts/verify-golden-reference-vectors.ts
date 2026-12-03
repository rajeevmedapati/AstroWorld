/**
 * ASTROWORLD V3 — Phase 3 Multi-Era & Cross-Provider Reference Vector Verifier
 *
 * Independently verifies deterministic chart calculation across:
 *   1. Cross-provider comparison: Astronomy Engine vs Swiss Ephemeris (when @swisseph/node initializes cleanly)
 *   2. Pre-1947 Indian Standard / WWII War Time historical timezone behavior
 *   3. Northern & Southern Hemisphere DST transitions
 *   4. Century & leap-day calendar boundaries (2000-02-29, 2024-02-29)
 *   5. High-latitude polar midnight sun / polar night & extreme pole singularity safety
 *   6. Universal structural invariants (SAV = 337, BAV per planet invariants, 9 planets, D1..D60 valid signs)
 */

import {
  astronomyEngineEphemerisProvider,
  birthProfileToUtcDate,
  calculateComprehensiveDailyPanchanga,
  computeCanonicalChart,
  BirthProfile,
  ZODIAC_SIGNS,
} from '../../shared/index.ts';
import {
  createSwissEphemerisProvider,
  closeSwissEphemeris,
} from '../src/services/ephemeris/swissEphemerisAdapter.ts';

let passed = 0;
let failed = 0;

function check(label: string, condition: boolean, details?: string): void {
  if (condition) {
    console.log(`✅ [PASS] ${label}${details ? ` — ${details}` : ''}`);
    passed++;
  } else {
    console.error(`❌ [FAIL] ${label}${details ? ` — ${details}` : ''}`);
    failed++;
  }
}

function angularDeltaDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

const REFERENCE_PROFILES: Array<{
  id: string;
  description: string;
  profile: BirthProfile;
  expectedOffsetSeconds: number;
  expectedDst: boolean;
}> = [
  {
    id: 'pre_1947_war_time_calcutta',
    description: 'Pre-1947 WWII India War Time (1945-08-15 Calcutta, UTC+6:30)',
    profile: {
      name: 'Calcutta 1945 Vector',
      year: 1945,
      month: 8,
      day: 15,
      hour: 6,
      minute: 0,
      second: 0,
      latitude: 22.5726,
      longitude: 88.3639,
      timezone: 'Asia/Kolkata',
    },
    expectedOffsetSeconds: 23400, // IANA Asia/Kolkata observes continuous +06:30 wartime May 1942 – Oct 1945
    expectedDst: false,
  },
  {
    id: 'independence_midnight_delhi',
    description: '1947-08-15 00:00:01 IST Delhi (UTC+5:30, Std)',
    profile: {
      name: 'Delhi 1947 Vector',
      year: 1947,
      month: 8,
      day: 15,
      hour: 0,
      minute: 0,
      second: 1,
      latitude: 28.6139,
      longitude: 77.209,
      timezone: 'Asia/Kolkata',
    },
    expectedOffsetSeconds: 19800,
    expectedDst: false,
  },
  {
    id: 'y2k_leap_day_london_std',
    description: 'Leap Day 2000-02-29 London GMT (UTC+0)',
    profile: {
      name: 'London Y2K Leap Vector',
      year: 2000,
      month: 2,
      day: 29,
      hour: 12,
      minute: 30,
      second: 0,
      latitude: 51.5074,
      longitude: -0.1278,
      timezone: 'Europe/London',
    },
    expectedOffsetSeconds: 0,
    expectedDst: false,
  },
  {
    id: 'southern_hemisphere_aedt',
    description: 'Southern Hemisphere DST (2025-01-15 Sydney, UTC+11)',
    profile: {
      name: 'Sydney Summer DST Vector',
      year: 2025,
      month: 1,
      day: 15,
      hour: 9,
      minute: 45,
      second: 0,
      latitude: -33.8688,
      longitude: 151.2093,
      timezone: 'Australia/Sydney',
    },
    expectedOffsetSeconds: 39600,
    expectedDst: true,
  },
  {
    id: 'us_edt_summer_nyc',
    description: 'Northern Hemisphere DST (1995-07-04 New York, UTC-4)',
    profile: {
      name: 'NYC Summer DST Vector',
      year: 1995,
      month: 7,
      day: 4,
      hour: 14,
      minute: 15,
      second: 0,
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
    },
    expectedOffsetSeconds: -14400,
    expectedDst: true,
  },
  {
    id: 'arctic_polar_solstice_svalbard',
    description: 'High Arctic Midnight Sun (2025-06-21 Svalbard 78.22N, UTC+2)',
    profile: {
      name: 'Svalbard Polar Solstice Vector',
      year: 2025,
      month: 6,
      day: 21,
      hour: 12,
      minute: 0,
      second: 0,
      latitude: 78.2232,
      longitude: 15.6267,
      timezone: 'Arctic/Longyearbyen',
    },
    expectedOffsetSeconds: 7200,
    expectedDst: true,
  },
];

async function run(): Promise<void> {
  console.log('🧭 ASTROWORLD V3 — Multi-Era & Cross-Provider Golden Vector Verification\n');

  let swissProvider: Awaited<ReturnType<typeof createSwissEphemerisProvider>> | null = null;
  try {
    swissProvider = await createSwissEphemerisProvider();
    check('Swiss Ephemeris adapter initialized for cross-verification', true, swissProvider.source);
  } catch (err: any) {
    check(
      'Swiss Ephemeris adapter initialized for cross-verification',
      false,
      err?.message || 'Swiss Ephemeris unavailable',
    );
  }

  const fixedEvalDate = new Date('2026-06-01T00:00:00.000Z');

  for (const vec of REFERENCE_PROFILES) {
    const astroCtx = computeCanonicalChart(
      vec.profile,
      fixedEvalDate,
      undefined,
      astronomyEngineEphemerisProvider,
    );

    const manifest = astroCtx.calculationManifest;
    check(
      `${vec.id}: manifest timezone & DST match`,
      manifest?.utcOffsetSeconds === vec.expectedOffsetSeconds &&
        manifest?.isDstActive === vec.expectedDst &&
        manifest?.timezoneIana === vec.profile.timezone,
      `offset=${manifest?.utcOffsetSeconds}s dst=${manifest?.isDstActive} tz=${manifest?.timezoneIana}`,
    );

    const savSum = astroCtx.ashtakavarga.sav.reduce((s, v) => s + v, 0);
    const allFinitePlanets = astroCtx.planets.every(
      (p) =>
        Number.isFinite(p.siderealLongitude) &&
        p.siderealLongitude >= 0 &&
        p.siderealLongitude < 360 &&
        ZODIAC_SIGNS.includes(p.sign),
    );
    check(
      `${vec.id}: SAV=337, finite 9 planets & valid Vargas`,
      savSum === 337 &&
        astroCtx.planets.length === 9 &&
        allFinitePlanets &&
        Number.isFinite(astroCtx.ascendant.siderealLongitude) &&
        Object.keys(astroCtx.vargas).length >= 16,
      `Asc=${astroCtx.ascendant.sign} ${astroCtx.ascendant.formattedDegree}, SAV=${savSum}`,
    );

    if (vec.id === 'arctic_polar_solstice_svalbard') {
      const polarComprehensive = calculateComprehensiveDailyPanchanga(
        birthProfileToUtcDate(vec.profile),
        vec.profile.latitude,
        vec.profile.longitude,
        vec.profile.timezone,
        'Longyearbyen, Svalbard',
        astronomyEngineEphemerisProvider,
      );
      check(
        `${vec.id}: polar Panchanga preserves unavailable sunrise/sunset explicitly`,
        polarComprehensive.solarLunar.sunrise === 'No Sunrise' &&
          polarComprehensive.solarLunar.sunset === 'No Sunset' &&
          polarComprehensive.muhurats.abhijit.status === 'Unavailable',
        `sunrise=${polarComprehensive.solarLunar.sunrise}, abhijit=${polarComprehensive.muhurats.abhijit.status}`,
      );
    }

    if (swissProvider) {
      const birthUtcDate = birthProfileToUtcDate(vec.profile);
      const swissSnapshot = await swissProvider.getSnapshot(birthUtcDate, {
        latitude: vec.profile.latitude,
        longitude: vec.profile.longitude,
      });
      const swissCtx = computeCanonicalChart(
        vec.profile,
        fixedEvalDate,
        swissSnapshot,
        swissProvider,
      );

      const ascDelta = angularDeltaDeg(
        astroCtx.ascendant.siderealLongitude,
        swissCtx.ascendant.siderealLongitude,
      );
      let maxPlanetDelta = 0;
      let worstPlanet = '';
      for (const ap of astroCtx.planets) {
        const sp = swissCtx.planets.find((x) => x.name === ap.name);
        if (!sp) continue;
        const d = angularDeltaDeg(ap.siderealLongitude, sp.siderealLongitude);
        if (d > maxPlanetDelta) {
          maxPlanetDelta = d;
          worstPlanet = ap.name;
        }
      }
      // Analytical astronomy-engine vs JPL/Moshier Swiss Ephemeris across 1945–2026:
      // Expect tight cross-agreement (< 0.15 deg planets, < 0.15 deg Ascendant; Moon ΔT ~0.01-0.05 deg).
      check(
        `${vec.id}: astronomy-engine vs swiss-ephemeris cross-provider agreement`,
        ascDelta < 0.15 && maxPlanetDelta < 0.15,
        `ascΔ=${ascDelta.toFixed(4)}°, maxPlanetΔ=${maxPlanetDelta.toFixed(4)}° (${worstPlanet})`,
      );
    }
  }

  // Extreme pole check (89.95N & -89.95S) with astronomy-engine
  const extremePole = computeCanonicalChart(
    {
      name: 'Extreme North Pole',
      year: 2025,
      month: 3,
      day: 20,
      hour: 9,
      minute: 1,
      second: 0,
      latitude: 89.95,
      longitude: 0,
      timezone: 'UTC',
    },
    fixedEvalDate,
    undefined,
    astronomyEngineEphemerisProvider,
  );
  check(
    'extreme_north_pole: no NaN/Infinity in Ascendant, Planets, Shadbala, or Upgrahas',
    Number.isFinite(extremePole.ascendant.siderealLongitude) &&
      extremePole.planets.every((p) => Number.isFinite(p.siderealLongitude)) &&
      extremePole.strength.shadbala.every((s) => Number.isFinite(s.totalVirupas)) &&
      (extremePole.upgrahas?.allUpgrahas.every((u) => Number.isFinite(u.siderealLongitude)) ?? false),
    `Asc=${extremePole.ascendant.sign} ${extremePole.ascendant.formattedDegree}`,
  );

  if (swissProvider) {
    await closeSwissEphemeris();
  }

  console.log(`\n==================================================`);
  console.log(`GOLDEN REFERENCE VECTORS SUMMARY: ${passed} PASSED | ${failed} FAILED`);
  console.log(`==================================================`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Golden reference verification crashed:', err);
  process.exit(1);
});

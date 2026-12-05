/**
 * ASTROWORLD — Canonical Chart Orchestrator
 * Pipeline: Astronomical Calculation -> Canonical Astrological Facts -> Classical Rule Engine -> Evidence/Provenance -> Interpretation Context.
 */

// @ts-ignore astronomy-engine has cjs/esm export
import * as Astronomy from 'astronomy-engine';
import {
  birthProfileToUtcDate,
  calculateAscendant,
  calculateLahiriAyanamsha,
  calculateMeanObliquityDeg,
  calculatePlanetaryPositions,
  computeLocalMeanTimeHours,
  computeTimezoneMetadataAtUtc,
  formatDMS,
  getNakshatraAndPada,
  localDateTimeToUtcDate,
  normalizeDegrees,
} from './astronomy.ts';
import { calculateAshtakavarga } from './ashtakavarga.ts';
import { getParashariAspectHouses } from './aspects.ts';
import { SIGN_LORDS, ZODIAC_SIGNS, SANSKRIT_PLANET_NAMES } from './constants.ts';
import { calculateVimshottariDasha, VIMSHOTTARI_DAYS_PER_YEAR } from './dasha.ts';
import { enrichPlanetaryDignity } from './dignity.ts';
import { calculateJaiminiFacts } from './jaimini.ts';
import { calculatePanchanga } from './panchanga.ts';
import { calculateTimingSignals } from './predictions.ts';
import { buildEvidencePool } from './provenance.ts';
import { calculateStrengthFacts } from './shadbala.ts';
import { calculateTransits } from './transits.ts';
import {
  AIInterpretationContext,
  BirthProfile,
  CalculationManifest,
  HouseInfo,
  PanchangaFacts,
  PlanetName,
  PlanetPosition,
} from './types.ts';
import type { SiderealEphemerisProvider, SiderealEphemerisSnapshot } from './ephemeris.ts';
import { generateAllShodashavargas } from './vargas.ts';
import { calculateYogasAndDoshas } from './yogas.ts';
import { calculateMidheaven, calculateChalitChart } from './chalit.ts';
import { calculateAllUpgrahas } from './upgrahas.ts';
import { calibratePastMilestones } from './pastCalibration.ts';
import { calculateAllSpecialPoints } from './specialPoints.ts';

export const DEFAULT_BIRTH_PROFILE: BirthProfile = {
  name: 'Swami Vivekananda',
  year: 1863,
  month: 1,
  day: 12,
  hour: 6,
  minute: 33,
  second: 0,
  latitude: 22.5726,
  longitude: 88.3639,
  timezone: 'Asia/Kolkata',
  cityName: 'Kolkata, West Bengal, India',
};

// Aliased for canonical engine references
/**
 * Backward-compatible alias for callers that previously imported this symbol.
 * This is demo data, NOT an astronomical golden/reference vector.
 */
export const GOLDEN_BENCHMARK_PROFILE = DEFAULT_BIRTH_PROFILE;

/** Explicit name for the built-in demo chart. */
export const DEFAULT_DEMO_PROFILE = DEFAULT_BIRTH_PROFILE;

/** Stable non-production profile used by engine integrity tests. */
export const TEST_BENCHMARK_PROFILE: BirthProfile = {
  name: 'Canonical Test Native',
  year: 2005,
  month: 8,
  day: 17,
  hour: 0,
  minute: 2,
  second: 0,
  latitude: 16.93407,
  longitude: 81.95522,
  timezone: 'Asia/Kolkata',
  cityName: 'Anaparthy, Andhra Pradesh, India',
  gender: 'male',
};

/**
 * Generate 12 whole sign houses and identify occupants and aspects.
 */
function buildHouses(
  ascendantSignIndex: number,
  planets: ReturnType<typeof enrichPlanetaryDignity>
): HouseInfo[] {
  const houseSignifications: string[] = [
    'Self, Physical Vitality, Appearance, Longevity, General Character (Tanu Bhava)',
    'Wealth, Family Assets, Speech, Food, Material Resources (Dhana Bhava)',
    'Siblings, Valour, Communication, Hands, Short Travel (Sahaja Bhava)',
    'Mother, Domestic Life, Real Estate, Vehicles, Inner Peace (Sukha Bhava)',
    'Children, Intellect, Speculative Wisdom, Purva Punya, Mantras (Putra Bhava)',
    'Enemies, Obstacles, Debts, Disease, Competitive Service (Ari Bhava)',
    'Spouse, Marriage, Long-term Partnerships, Public Relations (Yuvati Bhava)',
    'Longevity, Transformation, Mysteries, Sudden Events, Inheritance (Randhra Bhava)',
    'Father, Higher Dharma, Gurus, Fortune, Pilgrimage, Ethics (Dharma Bhava)',
    'Career, Profession, Social Status, Actions, Public Glory (Karma Bhava)',
    'Gains, Aspirations, Eldest Sibling, Social Networks, Profits (Labha Bhava)',
    'Losses, Liberation, Foreign Lands, Expenditure, Subconscious (Vyaya Bhava)',
  ];

  const houses: HouseInfo[] = [];

  for (let h = 1; h <= 12; h++) {
    const signIndex = (ascendantSignIndex + (h - 1)) % 12;
    const sign = ZODIAC_SIGNS[signIndex];
    const lord = SIGN_LORDS[sign];

    const occupants = planets
      .filter((p) => p.houseNumber === h)
      .map((p) => p.name);

    // Classical Parashari full graha drishti. Node special aspects are
    // intentionally excluded by default because schools differ on that rule.
    const aspectingPlanets = planets
      .filter((p) => p.houseNumber !== h)
      .filter((p) => getParashariAspectHouses(p.houseNumber, p.name).includes(h))
      .map((p) => p.name);

    houses.push({
      houseNumber: h,
      sign,
      signIndex,
      lord,
      occupants,
      aspectingPlanets: Array.from(new Set(aspectingPlanets)),
      significance: houseSignifications[h - 1],
    });
  }

  return houses;
}


/**
 * Convert a runtime ephemeris snapshot into the canonical Ascendant shape.
 */
function ascendantFromEphemerisSnapshot(snapshot: SiderealEphemerisSnapshot): ReturnType<typeof calculateAscendant> {
  const siderealLongitude = normalizeDegrees(snapshot.ascendantSiderealLongitude);
  const signIndex = Math.floor(siderealLongitude / 30);
  const sign = ZODIAC_SIGNS[signIndex];
  const degreeInSign = siderealLongitude % 30;
  const nakInfo = getNakshatraAndPada(siderealLongitude);

  return {
    tropicalLongitude: normalizeDegrees(siderealLongitude + snapshot.ayanamsha.degrees),
    siderealLongitude,
    sign,
    signIndex,
    degreeInSign,
    formattedDegree: formatDMS(degreeInSign),
    nakshatra: nakInfo.nakshatra,
    nakshatraNumber: nakInfo.nakshatraNumber,
    nakshatraLord: nakInfo.nakshatraLord,
    pada: nakInfo.pada,
  };
}

/**
 * Convert a runtime ephemeris snapshot into canonical D1 PlanetPosition facts.
 * Dignity is deliberately left to the existing canonical dignity engine.
 */
function planetsFromEphemerisSnapshot(
  snapshot: SiderealEphemerisSnapshot,
  ascendantSignIndex: number,
): PlanetPosition[] {
  const sun = snapshot.planets.find((p) => p.name === 'Sun');
  const sunSiderealLongitude = sun
    ? normalizeDegrees(sun.siderealLongitude)
    : undefined;

  return snapshot.planets.map((planet) => {
    const siderealLongitude = normalizeDegrees(planet.siderealLongitude);
    const signIndex = Math.floor(siderealLongitude / 30);
    const sign = ZODIAC_SIGNS[signIndex];
    const degreeInSign = siderealLongitude % 30;
    const speed = planet.longitudeSpeed ?? 0;
    const nakInfo = getNakshatraAndPada(siderealLongitude);

    let combust = false;
    let combustionLevel: 'CAZIMI' | 'DEEP_COMBUST' | 'COMBUST' | 'NONE' = 'NONE';
    if (sunSiderealLongitude !== undefined && planet.name !== 'Sun' && planet.name !== 'Rahu' && planet.name !== 'Ketu') {
      const diff = Math.min(
        Math.abs(siderealLongitude - sunSiderealLongitude),
        360 - Math.abs(siderealLongitude - sunSiderealLongitude),
      );
      const combustionOrbs: Record<string, number> = {
        Moon: 12.0,
        Mars: 17.0,
        Mercury: speed < 0 ? 12.0 : 14.0,
        Jupiter: 11.0,
        Venus: speed < 0 ? 8.0 : 10.0,
        Saturn: 15.0,
      };
      const limit = combustionOrbs[planet.name] || 10.0;
      if (diff <= 0.2833) {
        // Within 17 arcminutes = Cazimi (Astangata Mukta: In the Heart of the Sun)
        combust = false;
        combustionLevel = 'CAZIMI';
      } else if (diff <= 3.0) {
        combust = true;
        combustionLevel = 'DEEP_COMBUST';
      } else if (diff <= limit) {
        combust = true;
        combustionLevel = 'COMBUST';
      }
    }

    return {
      name: planet.name,
      sanskritName: SANSKRIT_PLANET_NAMES[planet.name],
      tropicalLongitude: normalizeDegrees(siderealLongitude + snapshot.ayanamsha.degrees),
      siderealLongitude,
      sign,
      signIndex,
      degreeInSign,
      formattedDegree: formatDMS(degreeInSign),
      houseNumber: ((signIndex - ascendantSignIndex + 12) % 12) + 1,
      nakshatra: nakInfo.nakshatra,
      nakshatraNumber: nakInfo.nakshatraNumber,
      nakshatraLord: nakInfo.nakshatraLord,
      pada: nakInfo.pada,
      speed,
      retrograde: speed < 0,
      combust,
      combustionLevel,
      dignity: 'NEUTRAL',
      dignityScore: 0,
      signLord: SIGN_LORDS[sign],
      naturalRelationshipToLord: 'NEUTRAL',
    };
  });
}

/**
 * Compute the complete canonical astrological dataset for a birth profile.
 * An optional precomputed ephemeris snapshot can be injected by a runtime
 * provider; when absent, the validated Astronomy Engine path is unchanged.
 */
export function computeCanonicalChart(
  profile: BirthProfile,
  evaluationDateUtc: Date = new Date(),
  ephemerisSnapshot?: SiderealEphemerisSnapshot,
  ephemerisProvider?: SiderealEphemerisProvider,
  birthUtcDateOverride?: Date,
): AIInterpretationContext {
  if (!profile || typeof profile.year !== 'number' || typeof profile.month !== 'number' || typeof profile.day !== 'number') {
    throw new Error('Valid BirthProfile is required to compute canonical chart.');
  }

  // 1. Precise astronomical time conversion.
  // Live astronomical views may already have an exact UTC instant; bypass civil
  // time reverse-resolution in that case, including DST-fold ambiguity.
  const birthUtcDate = birthUtcDateOverride ?? birthProfileToUtcDate(profile);
  const astroTime = new Astronomy.AstroTime(birthUtcDate);

  // 2. Lahiri Ayanamsha (Chitra Paksha)
  const ayanamsha = ephemerisSnapshot?.ayanamsha.degrees ?? calculateLahiriAyanamsha(astroTime);

  // 3. Ascendant (Lagna)
  const ascendant = ephemerisSnapshot
    ? ascendantFromEphemerisSnapshot(ephemerisSnapshot)
    : calculateAscendant(
        astroTime,
        profile.latitude,
        profile.longitude,
        ayanamsha,
      );

  // 4. D1 Planetary Positions
  const rawPlanets = ephemerisSnapshot
    ? planetsFromEphemerisSnapshot(ephemerisSnapshot, ascendant.signIndex)
    : calculatePlanetaryPositions(
        astroTime,
        ayanamsha,
        ascendant.signIndex,
      );

  // 5. Canonical Dignities
  const planets = enrichPlanetaryDignity(rawPlanets);

  // 6. 12 Houses
  const houses = buildHouses(ascendant.signIndex, planets);

  // 7. Shodashavargas (All 16 Divisional Charts)
  const vargas = generateAllShodashavargas(ascendant.siderealLongitude, planets);

  const timezone = profile.timezone || 'Asia/Kolkata';
  const tzMeta = computeTimezoneMetadataAtUtc(birthUtcDate, timezone);
  const lmtHour = computeLocalMeanTimeHours(birthUtcDate, profile.longitude);
  const ephemerisSource = ephemerisSnapshot?.source ?? ephemerisProvider?.source ?? 'astronomy-engine';

  // 7b. Sripathi Bhava Chalit Chart (Deepak Kapoor Chapter 11)
  const midheaven =
    typeof ephemerisSnapshot?.mcSiderealLongitude === 'number'
      ? { siderealLongitude: ephemerisSnapshot.mcSiderealLongitude }
      : calculateMidheaven(astroTime, profile.longitude, ayanamsha);
  const chalit = calculateChalitChart(planets, ascendant, midheaven.siderealLongitude);

  // 8. Panchanga (pass actual geographic observer + timezone for accurate sunrise, sunset & Vara)
  const panchanga = calculatePanchanga(
    planets,
    birthUtcDate,
    ayanamsha,
    {
      latitude: profile.latitude,
      longitude: profile.longitude,
      timezone,
    },
    ephemerisProvider,
  );

  // 8b. Enclosing Solar Horizon Window (day vs pre-sunrise/post-sunset night & solar sunrise-to-sunrise weekday)
  const sun = planets.find((p) => p.name === 'Sun')!;
  const sunriseDate = panchanga?.sunriseUtc ? new Date(panchanga.sunriseUtc) : undefined;
  const sunsetDate = panchanga?.sunsetUtc ? new Date(panchanga.sunsetUtc) : undefined;

  const findSolarEvent = (anchorUtc: Date, event: 'RISE' | 'SET'): Date | undefined => {
    if (Math.abs(profile.latitude) >= 89.5) return undefined;
    if (ephemerisProvider) {
      return ephemerisProvider.getHorizonEvent(anchorUtc, 'Sun', event, {
        latitude: profile.latitude,
        longitude: profile.longitude,
      }) ?? undefined;
    }
    try {
      const obs = new Astronomy.Observer(profile.latitude, profile.longitude, 0);
      const res = Astronomy.SearchRiseSet(Astronomy.Body.Sun, obs, event === 'RISE' ? 1 : -1, Astronomy.MakeTime(anchorUtc), 2);
      return res ? res.date : undefined;
    } catch {
      return undefined;
    }
  };

  let prevSunsetUtc: Date | undefined;
  let nextSunriseUtc: Date | undefined;
  let solarDayWeekday = tzMeta.civilWeekday0to6;
  let isDayBirthSolar: boolean | undefined;

  if (sunriseDate && sunsetDate && !Number.isNaN(sunriseDate.getTime()) && !Number.isNaN(sunsetDate.getTime())) {
    const bMs = birthUtcDate.getTime();
    const rMs = sunriseDate.getTime();
    const sMs = sunsetDate.getTime();
    isDayBirthSolar = bMs >= rMs && bMs < sMs;

    if (bMs < rMs) {
      const civilDateParts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      }).formatToParts(birthUtcDate);
      const cp: Record<string, number> = {};
      for (const part of civilDateParts) {
        if (part.type !== 'literal') cp[part.type] = parseInt(part.value, 10);
      }
      const todayMid = localDateTimeToUtcDate(cp.year, cp.month, cp.day, 0, 0, 0, timezone);
      const prevRise = findSolarEvent(new Date(todayMid.getTime() - 24 * 3600000), 'RISE');
      prevSunsetUtc = findSolarEvent(new Date(todayMid.getTime() - 12 * 3600000), 'SET');
      if (prevRise) {
        solarDayWeekday = computeTimezoneMetadataAtUtc(prevRise, timezone).civilWeekday0to6;
      } else {
        solarDayWeekday = (tzMeta.civilWeekday0to6 + 6) % 7;
      }
    } else {
      solarDayWeekday = computeTimezoneMetadataAtUtc(sunriseDate, timezone).civilWeekday0to6;
      if (bMs >= sMs) {
        nextSunriseUtc = findSolarEvent(new Date(sunsetDate.getTime() + 2 * 3600000), 'RISE');
      }
    }
  }

  panchanga.isDayBirth = isDayBirthSolar ?? null;

  // 8c. Classical Upgrahas (Deepak Kapoor Chapter 13)
  const upgrahas = calculateAllUpgrahas(
    sun.siderealLongitude,
    ascendant.signIndex,
    birthUtcDate,
    profile.latitude,
    profile.longitude,
    ayanamsha,
    sunriseDate,
    sunsetDate,
    timezone,
    ephemerisProvider
  );

  // 9. Vimshottari Dasha
  const moon = planets.find((p) => p.name === 'Moon')!;
  const dasha = calculateVimshottariDasha(
    moon.siderealLongitude,
    birthUtcDate,
    evaluationDateUtc,
  );

  // 10. Strength (Shadbala, Bhava Bala with Sripathi Madhyas, Avasthas)
  const bhavaMadhyasArray = [0, ...chalit.bhavas.map((b) => b.bhavaMadhya)];
  const strength = calculateStrengthFacts(
    planets,
    ascendant.signIndex,
    lmtHour,
    bhavaMadhyasArray,
    {
      birthDateUtc: birthUtcDate,
      ayanamsha,
      timezone,
      sunriseUtc: sunriseDate,
      sunsetUtc: sunsetDate,
      prevSunsetUtc,
      nextSunriseUtc,
      solarDayWeekday,
      obliquityDeg: calculateMeanObliquityDeg(astroTime),
      cusps: {
        ascendant: ascendant.siderealLongitude,
        mc: chalit.midheaven.longitude,
      },
    }
  );

  // 11. Yogas and Doshas
  const { yogas, doshas } = calculateYogasAndDoshas(planets, ascendant.sign);

  // 12. Jaimini Astrology
  const jaimini = calculateJaiminiFacts(planets, ascendant.signIndex, vargas['D9'], vargas['D10']);

  // 13. Ashtakavarga (337 Bindus)
  const ashtakavarga = calculateAshtakavarga(planets, ascendant.signIndex);

  // 14. Transits (Gochara)
  const transits = calculateTransits(
    planets,
    ascendant.signIndex,
    ashtakavarga,
    evaluationDateUtc,
    ephemerisProvider,
  );

  // 15. Timing and Predictions
  const timingSignals = calculateTimingSignals(
    dasha,
    transits,
    ashtakavarga,
    yogas,
    planets
  );

  // 15b. Past Calibration (The Daivajna Anchor)
  const pastCalibration = calibratePastMilestones(
    moon.siderealLongitude,
    birthUtcDate,
    evaluationDateUtc
  );

  // 16. Evidence and Provenance Pool
  // 15c. Special Sensitive Points, Sphutas, Pushkara & Karmic Mandala
  const specialPoints = calculateAllSpecialPoints(
    ascendant,
    planets,
    houses,
    vargas,
    panchanga?.tithi?.number || 1,
    solarDayWeekday,
    isDayBirthSolar
  );

  const calculationManifest: CalculationManifest = {
    engineName: ephemerisSource,
    engineVersion: ephemerisSnapshot?.ephemerisVersion || (ephemerisSource === 'astronomy-engine' ? 'astronomy-engine-2.1.19' : 'swiss-ephemeris'),
    ephemerisDataset: ephemerisSource === 'swiss-ephemeris' ? 'jpl-de431-de441' : 'analytical-vsop87-elp2000',
    zodiacType: 'sidereal',
    ayanamshaSystem: 'Lahiri_Chitrapaksha',
    ayanamshaDegrees: ayanamsha,
    houseSystem: 'WholeSign_SripathiChalit',
    lunarNodeType: 'MeanNode',
    nutationApplied: false,
    timeScaleUsed: 'UT1',
    timezoneIana: timezone,
    utcOffsetSeconds: tzMeta.offsetSeconds,
    isDstActive: tzMeta.isDstActive,
    observerLatitude: profile.latitude,
    observerLongitude: profile.longitude,
    computedAtUtcIso: new Date().toISOString(),
    dashaYearDays: VIMSHOTTARI_DAYS_PER_YEAR,
    licenseComplianceMode: ephemerisSource === 'swiss-ephemeris' ? 'AGPL_OR_COMMERCIAL_SWISSEPH' : 'MIT_OPEN',
  };

  const evidencePool = buildEvidencePool(
    ascendant,
    planets,
    houses,
    chalit,
    vargas,
    panchanga,
    dasha,
    strength,
    yogas,
    doshas,
    jaimini,
    ashtakavarga,
    transits,
    timingSignals,
    ephemerisSnapshot,
  );

  return {
    schemaVersion: '1.0',
    generatedAtIso: new Date().toISOString(),
    ephemeris: ephemerisSnapshot,
    calculationManifest,
    birthProfile: profile,
    ascendant,
    planets,
    houses,
    chalit,
    upgrahas,
    pastCalibration,
    vargas,
    panchanga,
    dasha,
    strength,
    yogas,
    doshas,
    jaimini,
    ashtakavarga,
    transits,
    timingSignals,
    specialPoints,
    evidencePool,
  };
}

/**
 * Real-Time Daily Live Panchang Calculator.
 * Dynamically computes Tithi, Nakshatra, Yoga, Karana, and Vara
 * for the exact current moment (Today, Tomorrow, or any target date).
 */
export function getLiveDailyPanchanga(
  date: Date = new Date(),
  latitude: number = 28.6139,
  longitude: number = 77.2090,
  timezone: string = 'Asia/Kolkata'
): PanchangaFacts {
  const tz = timezone || 'Asia/Kolkata';
  const localParts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  }).formatToParts(date);
  const local: Record<string, number> = {};
  for (const part of localParts) {
    if (part.type !== 'literal') local[part.type] = parseInt(part.value, 10);
  }

  const profile: BirthProfile = {
    name: 'Today Live Transit',
    year: local.year,
    month: local.month,
    day: local.day,
    hour: local.hour === 24 ? 0 : local.hour,
    minute: local.minute,
    second: local.second,
    latitude,
    longitude,
    timezone: tz,
  };

  const chart = computeCanonicalChart(profile, date, undefined, undefined, date);
  return chart.panchanga;
}

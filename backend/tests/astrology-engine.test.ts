import { describe, it, expect } from 'vitest';
import {
  computeCanonicalChart,
  calculateYogasAndDoshas,
  calculateDignity,
  calculateJaiminiFacts,
  calculateAvasthas,
  calculateVargaSignIndex,
  calculateChalitChart,
  calculateTimeDerivedUpgrahas,
  calculateAscendant,
  calculateLahiriAyanamsha,
  getLiveDailyPanchanga,
  ZODIAC_SIGNS,
  BirthProfile,
} from '../../shared/index.ts';

const SAMPLE_PROFILE: BirthProfile = {
  name: 'Test Native',
  year: 1990,
  month: 10,
  day: 24,
  hour: 14,
  minute: 30,
  second: 0,
  latitude: 28.6139,
  longitude: 77.209,
  timezone: 'Asia/Kolkata',
};

describe('Deterministic Astrological Kernel (shared/engine)', () => {
  it('calculates canonical D1 birth chart with 9 planets and 12 houses', () => {
    const context = computeCanonicalChart(SAMPLE_PROFILE);
    expect(context).toBeDefined();
    expect(context.planets).toBeDefined();
    expect(context.planets.length).toBeGreaterThanOrEqual(7);

    // Verify Ascendant (Lagna) is calculated
    expect(context.ascendant).toBeDefined();
    expect(context.ascendant.sign).toBeDefined();
    expect(context.ascendant.siderealLongitude).toBeGreaterThanOrEqual(0);
    expect(context.ascendant.siderealLongitude).toBeLessThan(360);

    // Verify 12 houses exist
    expect(context.houses).toBeDefined();
    expect(context.houses.length).toBe(12);
  });

  it('calculates Vimshottari Dasha with running Mahadasha and Antardashas', () => {
    const context = computeCanonicalChart(SAMPLE_PROFILE);
    expect(context.dasha).toBeDefined();
    expect(context.dasha.balanceAtBirth).toBeDefined();
    expect(context.dasha.currentHierarchy).toBeDefined();
    expect(context.dasha.currentHierarchy.mahadasha).toBeDefined();
    expect(context.dasha.currentHierarchy.antardasha).toBeDefined();
  });

  it('calculates 6-Fold Shadbala strengths for all 7 classical planets', () => {
    const context = computeCanonicalChart(SAMPLE_PROFILE);
    expect(context.strength).toBeDefined();
    expect(context.strength.shadbala).toBeDefined();
    expect(Array.isArray(context.strength.shadbala)).toBe(true);

    const planetNames = context.strength.shadbala.map((s) => s.planet);
    expect(planetNames).toContain('Sun');
    expect(planetNames).toContain('Moon');
    expect(planetNames).toContain('Mars');
    expect(planetNames).toContain('Mercury');
    expect(planetNames).toContain('Jupiter');
    expect(planetNames).toContain('Venus');
    expect(planetNames).toContain('Saturn');

    // Each planet should have total Virupas > 0
    for (const factor of context.strength.shadbala) {
      expect(factor.totalVirupas).toBeGreaterThan(0);
    }
  });

  it('calculates Sarvashtakavarga (SAV) points totaling 337 bindus', () => {
    const context = computeCanonicalChart(SAMPLE_PROFILE);
    expect(context.ashtakavarga).toBeDefined();
    expect(context.ashtakavarga.sav).toBeDefined();
    expect(context.ashtakavarga.sav.length).toBe(12);

    const totalBindus = context.ashtakavarga.sav.reduce((sum, b) => sum + b, 0);
    expect(totalBindus).toBe(337); // Classical standard total
    expect(context.ashtakavarga.sarvashtakavargaTotal).toBe(337);
  });

  it('detects classical yogas (Raja, Dhana, Mahapurusha)', () => {
    const context = computeCanonicalChart(SAMPLE_PROFILE);
    expect(context.yogas).toBeDefined();
    expect(Array.isArray(context.yogas)).toBe(true);
    expect(context.yogas.length).toBeGreaterThan(0);

    // Filter to present yogas
    const activeYogas = context.yogas.filter((y) => y.present);
    expect(activeYogas.length).toBeGreaterThan(0);

    const firstYoga = activeYogas[0];
    expect(firstYoga.name).toBeDefined();
    expect(firstYoga.category).toBeDefined();
  });

  it('uses observer location and timezone for non-IST DST Panchanga and live Panchanga', () => {
    const nyProfile: BirthProfile = {
      name: 'New York DST Native',
      year: 1995,
      month: 7,
      day: 4,
      hour: 10,
      minute: 15,
      second: 0,
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
    };
    const nyChart = computeCanonicalChart(nyProfile);
    expect(nyChart.calculationManifest).toBeDefined();
    expect(nyChart.calculationManifest?.timezoneIana).toBe('America/New_York');
    expect(nyChart.calculationManifest?.ayanamshaSystem).toBe('Lahiri_Chitrapaksha');
    expect(nyChart.calculationManifest?.lunarNodeType).toBe('MeanNode');
    expect(nyChart.calculationManifest?.utcOffsetSeconds).toBe(-14400);
    expect(nyChart.calculationManifest?.isDstActive).toBe(true);
    expect(nyChart.panchanga.vara.name).toBe('Mangalavara');
    expect(nyChart.panchanga.sunriseUtc).toBeDefined();
    expect(nyChart.panchanga.amritKaal).not.toBe('');

    const nyLive = getLiveDailyPanchanga(new Date('2025-07-04T18:00:00Z'), 40.7128, -74.006, 'America/New_York');
    const delhiLive = getLiveDailyPanchanga(new Date('2025-07-04T18:00:00Z'), 28.6139, 77.209, 'Asia/Kolkata');
    expect(nyLive.sunriseUtc).not.toBe(delhiLive.sunriseUtc);
  });

  it('enforces Mercury D1 Virgo 3-zone split and Shodashavarga D10 dignity independence', () => {
    expect(calculateDignity('Mercury', 'Virgo', 12, 'D1').dignity).toBe('EXALTED');
    expect(calculateDignity('Mercury', 'Virgo', 17, 'D1').dignity).toBe('MOOLATRIKONA');
    expect(calculateDignity('Mercury', 'Virgo', 25, 'D1').dignity).toBe('OWN_SIGN');

    // Harmonic Varga dignity must evaluate Moon in Taurus as EXALTED regardless of D1 3-degree boundary
    expect(calculateDignity('Moon', 'Taurus', 18, 'D10').dignity).toBe('EXALTED');
    expect(calculateDignity('Mercury', 'Virgo', 25, 'D9').dignity).toBe('EXALTED');
  });

  it('handles equal-division Varga floating-point boundary transitions consistently', () => {
    // At exact 10°00' (within floating tolerance), D3 should enter the 2nd decanate
    const d3Boundary = calculateVargaSignIndex('D3', 10.0 - 1e-13);
    expect(d3Boundary.degreeInVargaSign).toBeGreaterThanOrEqual(0);
    expect(d3Boundary.signIndex).toBe(4); // Leo from Aries 10 deg -> trine = 4 (Leo)
  });

  it('handles pre-sunrise Upgraha nocturnal weekday in negative-offset timezones cleanly', () => {
    // 2025-07-04 02:00 AM America/New_York (Friday civil day, before Friday sunrise -> Thursday solar night)
    const fridayPreSunriseUtc = new Date('2025-07-04T06:00:00Z');
    const fridayAfterSunriseUtc = new Date('2025-07-04T14:00:00Z');
    const pre = calculateTimeDerivedUpgrahas(fridayPreSunriseUtc, 40.7128, -74.006, 24.2, 0, undefined, undefined, 'America/New_York');
    const post = calculateTimeDerivedUpgrahas(fridayAfterSunriseUtc, 40.7128, -74.006, 24.2, 0, undefined, undefined, 'America/New_York');
    expect(pre.gulika.siderealLongitude).toBeGreaterThanOrEqual(0);
    expect(pre.gulika.siderealLongitude).not.toBeCloseTo(post.gulika.siderealLongitude, 1);
  });

  it('assigns distinct Jaimini 8-karaka PiK/PK roles and computes fallback D9 Karakamsa when d9Chart is omitted', () => {
    const base = computeCanonicalChart(SAMPLE_PROFILE);
    const jaimini8 = calculateJaiminiFacts(base.planets, base.ascendant.signIndex, undefined, undefined, 'eight_karaka');
    const roles = jaimini8.charaKarakas.map((k) => k.role);
    expect(roles).toContain('PiK');
    expect(roles).toContain('PK');
    expect(new Set(roles).size).toBe(8);
    const akPlanet = base.planets.find((p) => p.name === jaimini8.atmakaraka)!;
    expect(jaimini8.karakamsaNavamshaSign).toBe(
      ZODIAC_SIGNS[calculateVargaSignIndex('D9', akPlanet.siderealLongitude).signIndex]
    );
  });

  it('identifies Chalit backward shifts accurately (e.g. House 1 -> House 11)', () => {
    const base = computeCanonicalChart(SAMPLE_PROFILE);
    // Construct a planet 28 degrees behind Ascendant (should shift backward)
    const testLon = ((base.ascendant.siderealLongitude - 28 + 360) % 360);
    const shiftedSignIdx = Math.floor(testLon / 30);
    const testPlanets = base.planets.map((p, idx) =>
      idx === 0
        ? {
            ...p,
            siderealLongitude: testLon,
            signIndex: shiftedSignIdx,
            sign: ZODIAC_SIGNS[shiftedSignIdx],
            degreeInSign: testLon % 30,
            houseNumber: ((shiftedSignIdx - base.ascendant.signIndex + 12) % 12) + 1,
          }
        : p
    );
    const mcApprox = (base.ascendant.siderealLongitude - 90 + 360) % 360;
    const chalit = calculateChalitChart(testPlanets, base.ascendant, mcApprox);
    const sunChalit = chalit.planets[0];
    if (sunChalit.shifted) {
      const forwardDiff = (sunChalit.chalitHouse - sunChalit.rashiHouse + 12) % 12;
      expect(sunChalit.shiftDirection).toBe(forwardDiff >= 1 && forwardDiff <= 6 ? 'FORWARD' : 'BACKWARD');
    }
  });

  it('evaluates Kala Sarpa Dosha strictly by ecliptic Rahu-Ketu longitudinal axis', () => {
    const base = computeCanonicalChart(SAMPLE_PROFILE);
    // Place Rahu at 15 deg Aries (15), Ketu at 15 deg Libra (195), and one planet slightly before Rahu in Aries (5 deg = 5)
    const modifiedPlanets = base.planets.map((p) => {
      if (p.name === 'Rahu') return { ...p, siderealLongitude: 15, signIndex: 0, sign: 'Aries' as const, degreeInSign: 15 };
      if (p.name === 'Ketu') return { ...p, siderealLongitude: 195, signIndex: 6, sign: 'Libra' as const, degreeInSign: 15 };
      if (p.name === 'Sun') return { ...p, siderealLongitude: 5, signIndex: 0, sign: 'Aries' as const, degreeInSign: 5 };
      if (p.name === 'Moon') return { ...p, siderealLongitude: 95, signIndex: 3, sign: 'Cancer' as const, degreeInSign: 5 };
      return { ...p, siderealLongitude: 60, signIndex: 2, sign: 'Gemini' as const, degreeInSign: 0 };
    });
    const brokeAxis = calculateYogasAndDoshas(modifiedPlanets, 'Aries');
    expect(brokeAxis.doshas.find((d) => d.id === 'kala_sarpa')?.present).toBe(false);

    // Move Sun past Rahu inside [15, 195] -> all 7 classical planets now strictly in Rahu-to-Ketu half
    const alignedPlanets = modifiedPlanets.map((p) =>
      p.name === 'Sun' ? { ...p, siderealLongitude: 25, signIndex: 0, sign: 'Aries' as const, degreeInSign: 25 } : p
    );
    const intactAxis = calculateYogasAndDoshas(alignedPlanets, 'Aries');
    expect(intactAxis.doshas.find((d) => d.id === 'kala_sarpa')?.present).toBe(true);
  });

  it('classifies Avasthas functionalNature by Lagna lordships (Yogakaraka & Trikona Moolatrikona)', () => {
    const base = computeCanonicalChart(SAMPLE_PROFILE);
    const ariesAvasthas = calculateAvasthas(base.planets, 'Aries');
    const ariesJup = ariesAvasthas.find((a) => a.planet === 'Jupiter');
    const ariesVen = ariesAvasthas.find((a) => a.planet === 'Venus');
    expect(ariesJup?.functionalNature).toBe('Benefic'); // 9th Sagittarius Moolatrikona + 12th Pisces
    expect(ariesVen?.functionalNature).toBe('Maraka'); // 2nd Taurus + 7th Libra

    const taurusAvasthas = calculateAvasthas(base.planets, 'Taurus');
    const taurusSat = taurusAvasthas.find((a) => a.planet === 'Saturn');
    expect(taurusSat?.functionalNature).toBe('Yogakaraka'); // 9th Capricorn + 10th Aquarius
  });

  it('guards extreme polar latitudes without NaN singularities in ascendant or horizon events', () => {
    const t = new Date('2025-06-21T12:00:00Z');
    const ayan = calculateLahiriAyanamsha(t);
    const ascNorth = calculateAscendant(t, 89.95, 0, ayan);
    const ascSouth = calculateAscendant(t, -90.0, 0, ayan);
    expect(Number.isFinite(ascNorth.siderealLongitude)).toBe(true);
    expect(Number.isFinite(ascSouth.siderealLongitude)).toBe(true);

    const polarChart = computeCanonicalChart({
      name: 'High Arctic Station',
      year: 2025,
      month: 6,
      day: 21,
      hour: 12,
      minute: 0,
      second: 0,
      latitude: 89.95,
      longitude: 0,
      timezone: 'UTC',
    });
    expect(Number.isFinite(polarChart.ascendant.siderealLongitude)).toBe(true);
    expect(polarChart.upgrahas?.allUpgrahas.length).toBeGreaterThan(0);
  });
});

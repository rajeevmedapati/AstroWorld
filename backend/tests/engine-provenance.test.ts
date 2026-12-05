import { beforeAll, describe, expect, it } from 'vitest';
import {
  VIMSHOTTARI_DAYS_PER_YEAR,
  TEST_BENCHMARK_PROFILE,
  computeCanonicalChart,
  buildEvidencePool,
  hasParashariFullAspect,
} from '../../shared/index.ts';
import type {
  EvidenceRuleReferenceCode,
  EvidenceValueType,
} from '../../shared/index.ts';

const KNOWN_RULE_CODES = new Set<EvidenceRuleReferenceCode>([
  'EPHEMERIS_PROVIDER_CONTRACT',
  'ASCENDANT_POSITION',
  'D1_PLANET_DIGNITY',
  'VARGA_PLANET_PLACEMENT',
  'DASHA_ACTIVE_HIERARCHY',
  'DASHA_PERIOD_BOUNDARY',
  'YOGA_STRUCTURAL_PRESENCE',
  'ASHTAKAVARGA_SAV_TOTAL',
  'GOCHARA_TRANSIT_POSITION',
  'UNKNOWN_EVENT_DATE_LIMITATION',
  'SOLAR_INGRESS_BOUNDARY',
  'JAIMINI_ATMAKARAKA',
  'SHADBALA_CLASSICAL_TOTAL',
  'COMPLETE_SHADBALA_AVAILABILITY',
  'BHAVA_BALA_TOTAL',
  'CHALIT_PLANET_PLACEMENT',
  'DOSHA_STRUCTURAL_STATUS',
]);

const KNOWN_VALUE_TYPES = new Set<EvidenceValueType>([
  'NUMBER',
  'BOOLEAN',
  'STRING',
  'ENUM',
  'COMPOSITE',
  'TIMESTAMP',
]);

describe('canonical structural facts and provenance', () => {
  let context: ReturnType<typeof computeCanonicalChart>;

  beforeAll(() => {
    context = computeCanonicalChart(
      TEST_BENCHMARK_PROFILE,
      new Date('2026-12-05T07:00:00.000Z'),
    );
  });

  it('records the exact Vimshottari year constant and nullable solar day/night fact', () => {
    expect(VIMSHOTTARI_DAYS_PER_YEAR).toBe(365.25);
    expect(context.calculationManifest?.dashaYearDays).toBe(VIMSHOTTARI_DAYS_PER_YEAR);
    expect(
      context.panchanga.isDayBirth === null ||
      typeof context.panchanga.isDayBirth === 'boolean',
    ).toBe(true);
  });

  it('exposes typed retrograde, transit-aspect and Dosha mitigation facts', () => {
    const aspects = context.transits.planets.flatMap((planet) => planet.aspectsToNatal);
    const allowedAspectKinds = new Set([
      'CONJUNCTION',
      'PARASHARI_7TH',
      'MARS_4TH',
      'MARS_8TH',
      'JUPITER_5TH',
      'JUPITER_9TH',
      'SATURN_3RD',
      'SATURN_10TH',
      'WESTERN_TRINE_120',
      'WESTERN_SQUARE_90',
      'WESTERN_SEXTILE_60',
      'WESTERN_OPPOSITION_180',
    ]);
    expect(aspects.length).toBeGreaterThan(0);
    for (const aspect of aspects) {
      expect(allowedAspectKinds.has(aspect.aspectKind)).toBe(true);
      if (aspect.type === 'PARASHARI') {
        expect(aspect.houseDistance).toBeGreaterThanOrEqual(1);
        expect(aspect.houseDistance).toBeLessThanOrEqual(12);
      } else {
        expect(aspect.houseDistance).toBeUndefined();
        expect(typeof aspect.orbDegrees).toBe('number');
      }
    }

    for (const planet of context.planets) {
      expect([
        'VAKRI_NEECHA_UCHCHA_PHALA',
        'VAKRI_UCHCHA_NEECHA_PHALA',
        'NONE',
      ]).toContain(planet.retrogradeDignityModifier);
    }

    const allowedMitigators = new Set([
      'MARS_OWN_SIGN',
      'MARS_EXALTED',
      'JUPITER_FULL_PARASHARI_ASPECT_ON_MARS',
      'SATURN_FULL_PARASHARI_ASPECT_ON_MARS',
    ]);
    for (const dosha of context.doshas) {
      expect(Array.isArray(dosha.mitigationCodes)).toBe(true);
      expect(dosha.mitigationCodes.every((code) => allowedMitigators.has(code))).toBe(true);
    }

    const mars = context.planets.find((planet) => planet.name === 'Mars')!;
    const jupiter = context.planets.find((planet) => planet.name === 'Jupiter')!;
    const saturn = context.planets.find((planet) => planet.name === 'Saturn')!;
    const expectedKujaCodes: string[] = [];
    if (mars.sign === 'Capricorn') expectedKujaCodes.push('MARS_EXALTED');
    else if (mars.sign === 'Aries' || mars.sign === 'Scorpio') expectedKujaCodes.push('MARS_OWN_SIGN');
    if (hasParashariFullAspect(jupiter, mars)) expectedKujaCodes.push('JUPITER_FULL_PARASHARI_ASPECT_ON_MARS');
    if (hasParashariFullAspect(saturn, mars)) expectedKujaCodes.push('SATURN_FULL_PARASHARI_ASPECT_ON_MARS');
    expect(context.doshas.find((dosha) => dosha.id === 'kuja_dosha')?.mitigationCodes).toEqual(expectedKujaCodes);
    expect(context.doshas.find((dosha) => dosha.id === 'kala_sarpa')?.mitigationCodes).toEqual([]);
  });

  it('covers D9 and D10 placements plus strength, Bhava Bala, Chalit and Dosha facts', () => {
    const evidence = context.evidencePool;
    const d9 = evidence.filter((item) => item.factPath.startsWith('vargas.D9.planets.'));
    const d10 = evidence.filter((item) => item.factPath.startsWith('vargas.D10.planets.'));
    const bhava = evidence.filter((item) => item.ruleReferenceCode === 'BHAVA_BALA_TOTAL');
    const chalit = evidence.filter((item) => item.ruleReferenceCode === 'CHALIT_PLANET_PLACEMENT');
    const doshas = evidence.filter((item) => item.ruleReferenceCode === 'DOSHA_STRUCTURAL_STATUS');

    expect(d9).toHaveLength(context.vargas.D9.planets.length);
    expect(d10).toHaveLength(context.vargas.D10.planets.length);
    expect(bhava).toHaveLength(12);
    expect(chalit).toHaveLength(context.chalit?.planets.length ?? 0);
    expect(doshas).toHaveLength(context.doshas.length);

    if (context.strength.completeShadbala?.length) {
      const shadbala = evidence.filter((item) => item.ruleReferenceCode === 'SHADBALA_CLASSICAL_TOTAL');
      expect(shadbala).toHaveLength(context.strength.completeShadbala.length);
      for (const factor of context.strength.completeShadbala) {
        const record = shadbala.find((item) =>
          item.factPath === 'strength.completeShadbala.' + factor.planet + '.totalVirupas',
        );
        expect(record?.canonicalValue).toBe(factor.totalVirupas);
        expect(record?.valueType).toBe('NUMBER');
      }
    } else {
      expect(evidence).toContainEqual(
        expect.objectContaining({
          ruleReferenceCode: 'COMPLETE_SHADBALA_AVAILABILITY',
          canonicalValue: false,
        }),
      );
    }
  });

  it('records exact current MD, AD and PD start/end boundaries', () => {
    const hierarchy = context.dasha.currentHierarchy;
    const expected = [
      ['mahadasha', hierarchy.mahadasha],
      ['antardasha', hierarchy.antardasha],
      ['pratyantardasha', hierarchy.pratyantardasha],
    ] as const;
    const boundaryRecords = context.evidencePool.filter(
      (item) => item.ruleReferenceCode === 'DASHA_PERIOD_BOUNDARY',
    );
    expect(boundaryRecords).toHaveLength(6);

    for (const [key, period] of expected) {
      for (const boundary of ['start', 'end'] as const) {
        const expectedValue = boundary === 'start' ? period.startDateIso : period.endDateIso;
        const record = boundaryRecords.find(
          (item) => item.factPath === 'dasha.currentHierarchy.' + key + '.' + boundary + 'DateIso',
        );
        expect(record).toBeDefined();
        expect(record?.valueType).toBe('TIMESTAMP');
        expect(record?.canonicalValue).toBe(expectedValue);
        expect(new Date(String(record?.canonicalValue)).toISOString()).toBe(expectedValue);
      }
    }
  });

  it('fails closed when complete Shadbala is absent', () => {
    const strengthWithoutComplete = {
      ...context.strength,
      completeShadbala: undefined,
    };
    const evidence = buildEvidencePool(
      context.ascendant,
      context.planets,
      context.houses,
      context.chalit!,
      context.vargas,
      context.panchanga,
      context.dasha,
      strengthWithoutComplete,
      context.yogas,
      context.doshas,
      context.jaimini,
      context.ashtakavarga,
      context.transits,
      context.timingSignals,
      context.ephemeris,
    );

    expect(
      evidence.some((item) => item.ruleReferenceCode === 'SHADBALA_CLASSICAL_TOTAL'),
    ).toBe(false);
    expect(
      evidence.find((item) => item.evidenceId === 'EVID_SHADBALA_COMPLETE_UNAVAILABLE'),
    ).toMatchObject({
      ruleReferenceCode: 'COMPLETE_SHADBALA_AVAILABILITY',
      valueType: 'BOOLEAN',
      canonicalValue: false,
    });
  });

  it('emits unique, typed and repeatable evidence identifiers and values', () => {
    const evidence = context.evidencePool;
    const ids = evidence.map((item) => item.evidenceId);
    expect(new Set(ids).size).toBe(ids.length);

    for (const item of evidence) {
      expect(KNOWN_RULE_CODES.has(item.ruleReferenceCode)).toBe(true);
      expect(KNOWN_VALUE_TYPES.has(item.valueType)).toBe(true);
      expect(['string', 'number', 'boolean']).toContain(typeof item.canonicalValue);
      expect(item.evidenceId.length).toBeGreaterThan(0);
      expect(item.factPath.length).toBeGreaterThan(0);
      expect(item.evidenceId).not.toContain(TEST_BENCHMARK_PROFILE.name);
      expect(item.factPath).not.toContain(TEST_BENCHMARK_PROFILE.name);
      expect(item.factPath).not.toContain(String(TEST_BENCHMARK_PROFILE.latitude));
      expect(item.factPath).not.toContain(String(TEST_BENCHMARK_PROFILE.longitude));
      expect(item.factPath.toLowerCase()).not.toContain(TEST_BENCHMARK_PROFILE.timezone.toLowerCase());
      expect(item.evidenceId).not.toContain(String(TEST_BENCHMARK_PROFILE.year));
      expect(item.factPath).not.toContain(String(TEST_BENCHMARK_PROFILE.year));
    }

    const rebuilt = buildEvidencePool(
      context.ascendant,
      context.planets,
      context.houses,
      context.chalit!,
      context.vargas,
      context.panchanga,
      context.dasha,
      context.strength,
      context.yogas,
      context.doshas,
      context.jaimini,
      context.ashtakavarga,
      context.transits,
      context.timingSignals,
      context.ephemeris,
    );
    expect(rebuilt.map((item) => [item.evidenceId, item.valueType, item.canonicalValue])).toEqual(
      evidence.map((item) => [item.evidenceId, item.valueType, item.canonicalValue]),
    );
  });
});

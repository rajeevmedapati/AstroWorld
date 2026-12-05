/**
 * ASTROWORLD — Provenance & Evidence Registry
 * Maps existing calculated facts to typed structural evidence and classical references.
 * description and ruleReference remain presentation-only; machine consumers use the
 * ruleReferenceCode, factPath, valueType and canonicalValue fields.
 */

import {
  AscendantInfo,
  AshtakavargaFacts,
  ChalitChart,
  DoshaFact,
  EvidenceRecord,
  HouseInfo,
  JaiminiFacts,
  PanchangaFacts,
  PlanetPosition,
  StrengthFacts,
  TimingSignal,
  TransitFacts,
  VargaChart,
  VargaCode,
  VimshottariDashaFacts,
  YogaFact,
} from './types.ts';
import type { SiderealEphemerisSnapshot } from './ephemeris.ts';

export function buildEvidencePool(
  ascendant: AscendantInfo,
  planets: PlanetPosition[],
  houses: HouseInfo[],
  chalit: ChalitChart,
  vargas: Record<VargaCode, VargaChart>,
  panchanga: PanchangaFacts,
  dasha: VimshottariDashaFacts,
  strength: StrengthFacts,
  yogas: YogaFact[],
  doshas: DoshaFact[],
  jaimini: JaiminiFacts,
  ashtakavarga: AshtakavargaFacts,
  transits: TransitFacts,
  timingSignals: TimingSignal[],
  ephemerisSnapshot?: SiderealEphemerisSnapshot,
): EvidenceRecord[] {
  const pool: EvidenceRecord[] = [];

  const add = (record: EvidenceRecord): void => {
    pool.push(record);
  };

  if (ephemerisSnapshot) {
    const canonicalValue = ephemerisSnapshot.source + '|' + ephemerisSnapshot.ayanamsha.name + '|' + ephemerisSnapshot.ayanamsha.degrees.toFixed(9);
    add({
      evidenceId: 'EVID_EPHEMERIS_PROVIDER',
      category: 'ASTRONOMY',
      sourceSystem: ephemerisSnapshot.model,
      ruleReference: 'Runtime ephemeris provider contract',
      ruleReferenceCode: 'EPHEMERIS_PROVIDER_CONTRACT',
      factPath: 'ephemeris.source',
      factValue: ephemerisSnapshot.source + ' / ' + ephemerisSnapshot.ayanamsha.name + ' ' + ephemerisSnapshot.ayanamsha.degrees.toFixed(9) + '°',
      valueType: 'COMPOSITE',
      canonicalValue,
      description: 'Natal astronomical positions were supplied by the ' + ephemerisSnapshot.source + ' provider for ' + ephemerisSnapshot.calculationDateUtc + '.',
    });
  }

  add({
    evidenceId: 'EVID_LAGNA_POSITION',
    category: 'ASTRONOMY',
    sourceSystem: 'AstroWorld Canonical Ephemeris',
    ruleReference: 'Surya Siddhanta & BPHS Ch. 3 (Graha Guna Swarupa)',
    ruleReferenceCode: 'ASCENDANT_POSITION',
    factPath: 'chart.ascendant.siderealLongitude',
    factValue: ascendant.sign + ' ' + ascendant.formattedDegree + ' (' + ascendant.nakshatra + ' Pada ' + ascendant.pada + ')',
    valueType: 'NUMBER',
    canonicalValue: ascendant.siderealLongitude,
    description: 'Ascendant (Lagna) is precisely located at ' + ascendant.formattedDegree + ' in ' + ascendant.sign + ', governed by ' + ascendant.nakshatraLord + '.',
  });

  // D1 planets and D9/D10 varga placements.
  for (const p of planets) {
    const canonicalValue = [p.name, p.siderealLongitude.toFixed(9), p.sign, String(p.houseNumber), p.dignity, p.retrograde ? 'RETROGRADE' : 'DIRECT', p.retrogradeDignityModifier ?? 'NONE'].join('|');
    add({
      evidenceId: 'EVID_PLANET_' + p.name.toUpperCase() + '_D1',
      category: 'DIGNITY',
      sourceSystem: 'BPHS Classical Dignity Engine',
      ruleReference: 'BPHS Ch. 3 (Exaltation, Debilitation & Moolatrikona Rules)',
      ruleReferenceCode: 'D1_PLANET_DIGNITY',
      factPath: 'chart.d1.planets.' + p.name,
      factValue: p.sign + ' ' + p.formattedDegree + ', House ' + p.houseNumber + ', Dignity: ' + p.dignity,
      valueType: 'COMPOSITE',
      canonicalValue,
      description: p.name + ' occupies ' + p.sign + ' in house ' + p.houseNumber + ' with canonical dignity ' + p.dignity + ' (' + p.nakshatra + ' Pada ' + p.pada + ').',
    });
  }
  for (const vargaCode of ['D9', 'D10'] as const) {
    const chart = vargas[vargaCode];
    if (!chart) continue;
    for (const p of chart.planets) {
      add({
        evidenceId: 'EVID_VARGA_' + vargaCode + '_' + p.planet.toUpperCase(),
        category: 'VARGA',
        sourceSystem: 'Parashari Shodashavarga Engine',
        ruleReference: 'BPHS Ch. 6 (Shodashavarga Varga Ganita)',
        ruleReferenceCode: 'VARGA_PLANET_PLACEMENT',
        factPath: 'vargas.' + vargaCode + '.planets.' + p.planet,
        factValue: p.vargaSign + ', House ' + p.houseNumber + ', Dignity: ' + p.dignity,
        valueType: 'COMPOSITE',
        canonicalValue: [vargaCode, p.planet, p.vargaSign, String(p.houseNumber), p.dignity].join('|'),
        description: 'In ' + vargaCode + ' ' + (vargaCode === 'D9' ? 'Navamsha' : 'Dashamsha') + ', ' + p.planet + ' occupies ' + p.vargaSign + ' with independent dignity ' + p.dignity + '.',
      });
    }
  }

  // Active MD/AD/PD hierarchy plus exact boundaries for the current three periods.
  const curMd = dasha.currentHierarchy.mahadasha;
  const curAd = dasha.currentHierarchy.antardasha;
  const curPd = dasha.currentHierarchy.pratyantardasha;
  add({
    evidenceId: 'EVID_DASHA_ACTIVE_' + curMd.lord + '_' + curAd.subLord,
    category: 'DASHA',
    sourceSystem: 'Vimshottari Dasha Engine (120-Year Parashari Cycle)',
    ruleReference: 'BPHS Ch. 46 (Dasha Paddhati)',
    ruleReferenceCode: 'DASHA_ACTIVE_HIERARCHY',
    factPath: 'dasha.currentHierarchy',
    factValue: curMd.lord + ' MD / ' + curAd.subLord + ' AD / ' + (curPd.pratyantarLord ?? 'UNKNOWN') + ' PD (Balance at birth: ' + dasha.balanceAtBirth.rulingLord + ' ' + dasha.balanceAtBirth.balanceYears + 'y)',
    valueType: 'COMPOSITE',
    canonicalValue: [curMd.lord, curAd.subLord ?? '', curPd.pratyantarLord ?? ''].join('|'),
    description: 'Active Mahadasha of ' + curMd.lord + ' with Antardasha of ' + curAd.subLord + ' (' + curAd.startDateIso.slice(0, 10) + ' to ' + curAd.endDateIso.slice(0, 10) + ').',
  });
  const currentPeriods = [
    { key: 'mahadasha', period: curMd },
    { key: 'antardasha', period: curAd },
    { key: 'pratyantardasha', period: curPd },
  ] as const;
  for (const { key, period } of currentPeriods) {
    const lordParts = [period.lord, period.subLord, period.pratyantarLord].filter(Boolean) as string[];
    const lordPath = lordParts.map((value) => value.toUpperCase()).join('_');
    for (const boundary of ['START', 'END'] as const) {
      const timestamp = boundary === 'START' ? period.startDateIso : period.endDateIso;
      add({
        evidenceId: 'EVID_DASHA_BOUNDARY_' + key.toUpperCase() + '_' + lordPath + '_' + boundary,
        category: 'DASHA',
        sourceSystem: 'Vimshottari Dasha Engine (120-Year Parashari Cycle)',
        ruleReference: 'BPHS Ch. 46 (Dasha Paddhati)',
        ruleReferenceCode: 'DASHA_PERIOD_BOUNDARY',
        factPath: 'dasha.currentHierarchy.' + key + '.' + boundary.toLowerCase() + 'DateIso',
        factValue: timestamp,
        valueType: 'TIMESTAMP',
        canonicalValue: timestamp,
        description: 'Exact ' + key + ' ' + boundary.toLowerCase() + ' boundary from the deterministic Vimshottari hierarchy.',
      });
    }
  }

  // Present Yogas are structural boolean evidence; descriptions remain UI-only.
  for (const y of yogas.filter((x) => x.present)) {
    add({
      evidenceId: 'EVID_YOGA_' + y.id.toUpperCase(),
      category: 'YOGA',
      sourceSystem: 'Classical Yoga Evaluator',
      ruleReference: y.bphsReference,
      ruleReferenceCode: 'YOGA_STRUCTURAL_PRESENCE',
      factPath: 'yogas.' + y.id + '.present',
      factValue: 'PRESENT - Forming planets: ' + y.formingPlanets.join(', '),
      valueType: 'BOOLEAN',
      canonicalValue: true,
      description: y.name + ' is canonically confirmed: ' + y.classicalRule,
    });
  }

  add({
    evidenceId: 'EVID_ASHTAKAVARGA_SAV',
    category: 'ASHTAKAVARGA',
    sourceSystem: 'Parashari 337-Bindu SAV Engine',
    ruleReference: 'BPHS Ch. 66-72 (Ashtakavarga Adhyaya)',
    ruleReferenceCode: 'ASHTAKAVARGA_SAV_TOTAL',
    factPath: 'ashtakavarga.sarvashtakavargaTotal',
    factValue: ashtakavarga.sarvashtakavargaTotal + ' bindus total across 12 signs. Strong signs: ' + ashtakavarga.strongSigns.join(', '),
    valueType: 'NUMBER',
    canonicalValue: ashtakavarga.sarvashtakavargaTotal,
    description: 'Samudayashtakavarga distributes ' + ashtakavarga.sarvashtakavargaTotal + ' bindus across 12 houses; houses with >28 bindus indicate structural strength.',
  });

  // Full Shadbala is only emitted when the engine supplies the full calculation.
  if (strength.completeShadbala && strength.completeShadbala.length > 0) {
    for (const factor of strength.completeShadbala) {
      add({
        evidenceId: 'EVID_SHADBALA_' + factor.planet.toUpperCase() + '_TOTAL',
        category: 'STRENGTH',
        sourceSystem: 'Classical Full Shadbala Engine',
        ruleReference: 'Six-fold Shadbala virupa total',
        ruleReferenceCode: 'SHADBALA_CLASSICAL_TOTAL',
        factPath: 'strength.completeShadbala.' + factor.planet + '.totalVirupas',
        factValue: factor.totalVirupas + ' virupas (required ' + factor.requiredVirupas + ')',
        valueType: 'NUMBER',
        canonicalValue: factor.totalVirupas,
        description: 'Complete Shadbala total for ' + factor.planet + '; full-classical calculation provenance is recorded separately in the strength methodology.',
      });
    }
  } else {
    add({
      evidenceId: 'EVID_SHADBALA_COMPLETE_UNAVAILABLE',
      category: 'STRENGTH',
      sourceSystem: 'Classical Full Shadbala Engine',
      ruleReference: 'Complete Shadbala availability gate',
      ruleReferenceCode: 'COMPLETE_SHADBALA_AVAILABILITY',
      factPath: 'strength.completeShadbala.available',
      factValue: 'UNAVAILABLE',
      valueType: 'BOOLEAN',
      canonicalValue: false,
      description: 'Complete Shadbala is unavailable for this calculation; partial strength values must not be presented as complete classical Shadbala.',
    });
  }
  for (const bhava of strength.bhavaBala) {
    add({
      evidenceId: 'EVID_BHAVA_BALA_HOUSE_' + String(bhava.houseNumber).padStart(2, '0'),
      category: 'STRENGTH',
      sourceSystem: 'Classical Bhava Bala Engine',
      ruleReference: 'Bhava Bala virupa total',
      ruleReferenceCode: 'BHAVA_BALA_TOTAL',
      factPath: 'strength.bhavaBala.' + bhava.houseNumber + '.totalVirupas',
      factValue: bhava.totalVirupas + ' virupas',
      valueType: 'NUMBER',
      canonicalValue: bhava.totalVirupas,
      description: 'Bhava Bala total for house ' + bhava.houseNumber + '.',
    });
  }

  // Chalit placements are passed in from canonicalChart; no calculation is repeated.
  for (const placement of chalit.planets) {
    add({
      evidenceId: 'EVID_CHALIT_PLANET_' + placement.planet.toUpperCase(),
      category: 'CHALIT',
      sourceSystem: 'Sripathi Chalit Engine',
      ruleReference: 'Sripathi Bhava Madhya placement',
      ruleReferenceCode: 'CHALIT_PLANET_PLACEMENT',
      factPath: 'chalit.planets.' + placement.planet,
      factValue: 'Rashi house ' + placement.rashiHouse + '; Chalit house ' + placement.chalitHouse + '; shifted ' + placement.shifted,
      valueType: 'COMPOSITE',
      canonicalValue: [placement.planet, String(placement.rashiHouse), String(placement.chalitHouse), placement.shifted ? 'SHIFTED' : 'SAME', placement.shiftDirection ?? 'SAME'].join('|'),
      description: placement.planet + ' occupies Rashi house ' + placement.rashiHouse + ' and Sripathi Chalit house ' + placement.chalitHouse + '.',
    });
  }

  for (const dosha of doshas) {
    add({
      evidenceId: 'EVID_DOSHA_' + dosha.id.toUpperCase(),
      category: 'DOSHA',
      sourceSystem: 'Classical Dosha Evaluator',
      ruleReference: 'Registered deterministic Dosha predicate and mitigation facts',
      ruleReferenceCode: 'DOSHA_STRUCTURAL_STATUS',
      factPath: 'doshas.' + dosha.id,
      factValue: (dosha.present ? 'PRESENT' : 'ABSENT') + '; severity ' + dosha.severity + '; mitigation codes ' + (dosha.mitigationCodes.join(',') || 'NONE'),
      valueType: 'COMPOSITE',
      canonicalValue: [dosha.present ? 'PRESENT' : 'ABSENT', dosha.severity, dosha.mitigationCodes.join(',')].join('|'),
      description: dosha.name + ' structural status and registered mitigator codes.',
    });
  }

  // Transit records.
  for (const tp of transits.planets.filter((p) => ['Jupiter', 'Saturn', 'Rahu'].includes(p.planet))) {
    add({
      evidenceId: 'EVID_TRANSIT_' + tp.planet.toUpperCase(),
      category: 'TRANSIT',
      sourceSystem: 'Gochara Transit Engine',
      ruleReference: 'Phaladeepika Ch. 26 (Gochara Phala)',
      ruleReferenceCode: 'GOCHARA_TRANSIT_POSITION',
      factPath: 'transits.planets.' + tp.planet,
      factValue: tp.sign + ' (' + tp.formattedDegree + '), House ' + tp.natalLagnaHouse + ' from Lagna, House ' + tp.chandraLagnaHouse + ' from Moon',
      valueType: 'COMPOSITE',
      canonicalValue: [tp.planet, tp.siderealLongitude.toFixed(9), tp.sign, String(tp.natalLagnaHouse), String(tp.chandraLagnaHouse), String(tp.ashtakavargaBindus)].join('|'),
      description: 'Transit ' + tp.planet + ' is transiting ' + tp.sign + ' in house ' + tp.natalLagnaHouse + ' from Lagna with ' + tp.ashtakavargaBindus + ' SAV bindus.',
    });
  }

  add({
    evidenceId: 'EVID_LIMITATION_NO_FABRICATED_DATES',
    category: 'TRANSIT',
    sourceSystem: 'AstroWorld Safety/Provenance Layer',
    ruleReference: 'No unsupported deterministic event dates',
    ruleReferenceCode: 'UNKNOWN_EVENT_DATE_LIMITATION',
    factPath: 'timingSignals.unknown',
    factValue: 'UNKNOWN',
    valueType: 'ENUM',
    canonicalValue: 'UNKNOWN',
    description: 'Long-horizon speculative event dates remain unknown unless independently supported by sufficient Dasha, transit, and other evidence-backed confluence.',
  });

  if (transits.solarIngress) {
    add({
      evidenceId: 'EVID_TRANSIT_SUN_INGRESS_' + transits.solarIngress.targetSign.toUpperCase(),
      category: 'TRANSIT',
      sourceSystem: 'Gochara Transit Engine',
      ruleReference: 'Sidereal solar longitude boundary search',
      ruleReferenceCode: 'SOLAR_INGRESS_BOUNDARY',
      factPath: 'transits.solarIngress.timestampUtc',
      factValue: 'Next sidereal solar ingress into ' + transits.solarIngress.targetSign + ' at ' + transits.solarIngress.timestampUtc,
      valueType: 'TIMESTAMP',
      canonicalValue: transits.solarIngress.timestampUtc,
      description: 'The next sidereal solar ingress into ' + transits.solarIngress.targetSign + ' is computed by a forward bracket and bisection on the 30° sidereal boundary.',
    });
  }

  add({
    evidenceId: 'EVID_JAIMINI_ATMAKARAKA',
    category: 'ASTRONOMY',
    sourceSystem: 'Jaimini Upadesha Sutras',
    ruleReference: 'Jaimini Sutras 1.1.10-15',
    ruleReferenceCode: 'JAIMINI_ATMAKARAKA',
    factPath: 'jaimini.atmakaraka',
    factValue: 'AK: ' + jaimini.atmakaraka + ', Karakamsa: ' + jaimini.karakamsaNavamshaSign,
    valueType: 'COMPOSITE',
    canonicalValue: jaimini.atmakaraka + '|' + jaimini.karakamsaNavamshaSign,
    description: 'Atmakaraka is ' + jaimini.atmakaraka + ', and the soul Karakamsa sign in Navamsha is ' + jaimini.karakamsaNavamshaSign + '.',
  });

  return pool;
}
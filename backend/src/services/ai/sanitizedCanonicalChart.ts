import { createHash } from 'node:crypto';
import {
  D60_CONVENTION,
  VARGA_METADATA_LIST,
  type AIInterpretationContext,
  type AscendantInfo,
  type BirthProfile,
  type ChalitChart,
  type DoshaFact,
  type EvidenceRecord,
  type EvidenceRuleReferenceCode,
  type JaiminiFacts,
  type PlanetName,
  type PlanetPosition,
  type ShadbalaFactor,
  type TimingSignal,
  type TransitAspectKind,
  type VargaCode,
  type VargaChart,
  type VargaPlanetPlacement,
  type VimshottariDashaFacts,
  type YogaFact,
} from '../../../../shared/index.ts';
import { canonicalizeRfc8785 } from './canonicalJson.ts';

export interface RequestedWindowUtc {
  fromUtc: string;
  toUtc: string;
}

export interface SanitizeChartForAIOptions {
  chartRefId: string;
  evaluationDateUtc: Date;
  requestedWindowUtc?: RequestedWindowUtc;
  includeWesternOverlay?: boolean;
  includeGender?: boolean;
}

export class SanitizedChartError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SanitizedChartError';
    this.code = code;
  }
}

export type SanitizedPlanetPosition = Pick<
  PlanetPosition,
  | 'name'
  | 'sanskritName'
  | 'tropicalLongitude'
  | 'siderealLongitude'
  | 'sign'
  | 'signIndex'
  | 'degreeInSign'
  | 'formattedDegree'
  | 'houseNumber'
  | 'nakshatra'
  | 'nakshatraNumber'
  | 'nakshatraLord'
  | 'pada'
  | 'speed'
  | 'retrograde'
  | 'combust'
  | 'dignity'
  | 'dignityScore'
  | 'signLord'
  | 'naturalRelationshipToLord'
> & {
  combustionLevel?: PlanetPosition['combustionLevel'];
  retrogradeDignityModifier?: PlanetPosition['retrogradeDignityModifier'];
};

export type SanitizedAscendant = Pick<
  AscendantInfo,
  | 'tropicalLongitude'
  | 'siderealLongitude'
  | 'sign'
  | 'signIndex'
  | 'degreeInSign'
  | 'formattedDegree'
  | 'nakshatra'
  | 'nakshatraNumber'
  | 'nakshatraLord'
  | 'pada'
>;

export type SanitizedHouseInfo = Pick<
  AIInterpretationContext['houses'][number],
  'houseNumber' | 'sign' | 'signIndex' | 'lord' | 'occupants' | 'aspectingPlanets'
>;

export type SanitizedChalit = Pick<ChalitChart, 'bhavas' | 'planets' | 'midheaven'>;

export type SanitizedVargaPlanetPlacement = Pick<
  VargaPlanetPlacement,
  | 'planet'
  | 'sourceSign'
  | 'vargaSign'
  | 'vargaSignIndex'
  | 'degreeInVargaSign'
  | 'houseNumber'
  | 'dignity'
>;

export type SanitizedVargaChart = Pick<
  VargaChart,
  | 'code'
  | 'name'
  | 'sanskritName'
  | 'divisionNumber'
  | 'ascendantSign'
  | 'ascendantSignIndex'
> & {
  planets: SanitizedVargaPlanetPlacement[];
  specialAmshaNames?: Record<string, string>;
};

export type SanitizedDashaPeriod = Pick<
  AIInterpretationContext['dasha']['currentHierarchy']['mahadasha'],
  | 'level'
  | 'lord'
  | 'subLord'
  | 'pratyantarLord'
  | 'startDateIso'
  | 'endDateIso'
  | 'durationYears'
  | 'path'
  | 'activeNow'
>;

export interface SanitizedDashaTimelineAntardasha {
  period: SanitizedDashaPeriod;
  pratyantardashas?: SanitizedDashaPeriod[];
}

export interface SanitizedDashaTimelineMahadasha {
  period: SanitizedDashaPeriod;
  antardashas: SanitizedDashaTimelineAntardasha[];
}

export interface SanitizedDashaFacts {
  balanceAtBirth: AIInterpretationContext['dasha']['balanceAtBirth'];
  currentHierarchy: {
    mahadasha: SanitizedDashaPeriod;
    antardasha: SanitizedDashaPeriod;
    pratyantardasha: SanitizedDashaPeriod;
  };
  mahadashaTimeline: SanitizedDashaTimelineMahadasha[];
}

export type SanitizedShadbalaFactor = Pick<
  ShadbalaFactor,
  | 'planet'
  | 'sthanaBala'
  | 'digBala'
  | 'kalaBala'
  | 'chestaBala'
  | 'naisargikaBala'
  | 'drikBala'
  | 'totalVirupas'
  | 'totalRupas'
  | 'requiredVirupas'
  | 'strengthRatio'
  | 'rank'
  | 'ishtaPhala'
  | 'kashtaPhala'
  | 'subBreakdown'
> & {
  meetsClassicalMinimum: boolean;
};

export interface SanitizedStrengthFacts {
  primaryMethodology: 'classical_full';
  shadbala: SanitizedShadbalaFactor[];
  bhavaBala: AIInterpretationContext['strength']['bhavaBala'];
  avasthas: AIInterpretationContext['strength']['avasthas'];
}

export type SanitizedYogaFact = Pick<
  YogaFact,
  | 'id'
  | 'name'
  | 'category'
  | 'present'
  | 'formingPlanets'
  | 'housesInvolved'
  | 'interpretationStatus'
  | 'schoolDependent'
> & {
  structuralRuleCode: string;
  sourceReferenceCode: string;
};

export type SanitizedDoshaFact = Pick<
  DoshaFact,
  | 'id'
  | 'name'
  | 'present'
  | 'mitigationCodes'
  | 'schoolDependent'
  | 'interpretationStatus'
> & {
  structuralConditionCode: string;
};

export interface SanitizedCharaKaraka {
  role: AIInterpretationContext['jaimini']['charaKarakas'][number]['role'];
  planet: PlanetName;
  degreeInSign: number;
  formattedDegree: string;
  sign: AIInterpretationContext['jaimini']['charaKarakas'][number]['sign'];
}

export interface SanitizedJaiminiFacts {
  charaKarakas: SanitizedCharaKaraka[];
  atmakaraka: PlanetName;
  amatyakaraka?: PlanetName;
  amatyakarakaDetails?: {
    planet: PlanetName;
    degreeInSign: number;
    formattedDegree: string;
    d1Sign: AIInterpretationContext['jaimini']['amatyakarakaDetails'] extends infer T
      ? T extends { d1Sign: infer S } ? S : never
      : never;
    d1House: number;
    d9Sign?: AIInterpretationContext['jaimini']['amatyakarakaDetails'] extends infer T
      ? T extends { d9Sign?: infer S } ? S : never
      : never;
    d9House?: number;
    d10Sign?: AIInterpretationContext['jaimini']['amatyakarakaDetails'] extends infer T
      ? T extends { d10Sign?: infer S } ? S : never
      : never;
    d10House?: number;
  };
  karakaScheme?: AIInterpretationContext['jaimini']['karakaScheme'];
  karakamsaSign: AIInterpretationContext['jaimini']['karakamsaSign'];
  karakamsaNavamshaSign: AIInterpretationContext['jaimini']['karakamsaNavamshaSign'];
  tenthFromKarakamsaNavamsha?: {
    sign: AIInterpretationContext['jaimini']['karakamsaSign'];
    signIndex: number;
    occupants: PlanetName[];
  };
  arudhaLagna: AIInterpretationContext['jaimini']['arudhaLagna'];
  upapadaLagna: AIInterpretationContext['jaimini']['upapadaLagna'];
  rajyaPadaA10?: AIInterpretationContext['jaimini']['rajyaPadaA10'];
}

export interface SanitizedParashariAspect {
  natalPlanet: PlanetName;
  type: 'PARASHARI';
  aspectKind: Exclude<TransitAspectKind, 'WESTERN_TRINE_120' | 'WESTERN_SQUARE_90' | 'WESTERN_SEXTILE_60' | 'WESTERN_OPPOSITION_180'>;
  houseDistance: number;
}

export interface SanitizedWesternAspect {
  natalPlanet: PlanetName;
  type: 'WESTERN_OPTIONAL';
  aspectKind: 'TRINE_120' | 'SQUARE_90' | 'SEXTILE_60' | 'OPPOSITION_180';
  orbDegrees?: number;
}

export interface SanitizedTransitPlanet {
  planet: PlanetName;
  siderealLongitude: number;
  sign: AIInterpretationContext['transits']['planets'][number]['sign'];
  degreeInSign: number;
  formattedDegree: string;
  retrograde: boolean;
  natalLagnaHouse: number;
  chandraLagnaHouse: number;
  ashtakavargaBindus: number;
  parashariAspectsToNatal: SanitizedParashariAspect[];
  westernOptionalAspectsToNatal?: SanitizedWesternAspect[];
}

export interface SanitizedTransitFacts {
  queryDateIso: string;
  planets: SanitizedTransitPlanet[];
  solarIngress?: {
    timestampUtc: string;
    targetSign: AIInterpretationContext['transits']['solarIngress'] extends infer T
      ? T extends { targetSign: infer S } ? S : never
      : never;
  };
  sadeSati: {
    active: boolean;
    phase: AIInterpretationContext['transits']['sadeSati']['phase'];
    saturnSign: AIInterpretationContext['transits']['sadeSati']['saturnSign'];
    moonSign: AIInterpretationContext['transits']['sadeSati']['moonSign'];
  };
}

export interface SanitizedCandidateTimingSignal {
  id: string;
  domain: TimingSignal['domain'];
  precision: TimingSignal['precision'];
  exactTimestampUtc?: string;
  windowStartIso?: string;
  windowEndIso?: string;
  confluenceBasis: TimingSignal['confluenceBasis'];
  evidenceIds: string[];
  candidateOnly: true;
}

export type SanitizedEvidenceRecord = Pick<
  EvidenceRecord,
  'evidenceId' | 'category' | 'sourceSystem' | 'ruleReferenceCode' | 'factPath' | 'factValue'
>;

export interface SanitizedCanonicalChartV1 {
  schemaVersion: '1.0';
  chartRefId: string;
  chartContentHashSha256: string;
  evaluationContext: {
    evaluationDateUtc: string;
    ageYearsFloor?: number;
    gender?: BirthProfile['gender'];
    requestedWindowUtc?: RequestedWindowUtc;
  };
  calculationManifest: {
    engineName: NonNullable<AIInterpretationContext['calculationManifest']>['engineName'];
    engineVersion: string;
    ephemerisDataset: NonNullable<AIInterpretationContext['calculationManifest']>['ephemerisDataset'];
    zodiacType: NonNullable<AIInterpretationContext['calculationManifest']>['zodiacType'];
    ayanamshaSystem: NonNullable<AIInterpretationContext['calculationManifest']>['ayanamshaSystem'];
    ayanamshaDegrees: number;
    houseSystem: NonNullable<AIInterpretationContext['calculationManifest']>['houseSystem'];
    lunarNodeType: NonNullable<AIInterpretationContext['calculationManifest']>['lunarNodeType'];
    nutationApplied: boolean;
    timeScaleUsed: NonNullable<AIInterpretationContext['calculationManifest']>['timeScaleUsed'];
    dashaYearDays: number;
    licenseComplianceMode: NonNullable<AIInterpretationContext['calculationManifest']>['licenseComplianceMode'];
  };
  ascendant: SanitizedAscendant;
  planets: SanitizedPlanetPosition[];
  houses: SanitizedHouseInfo[];
  chalit: SanitizedChalit;
  vargas: Record<VargaCode, SanitizedVargaChart> & {
    vargaConventions: { d60Method: string };
  };
  panchanga: {
    tithi: AIInterpretationContext['panchanga']['tithi'];
    vara: AIInterpretationContext['panchanga']['vara'];
    nakshatra: AIInterpretationContext['panchanga']['nakshatra'];
    yoga: AIInterpretationContext['panchanga']['yoga'];
    karana: AIInterpretationContext['panchanga']['karana'];
    ayanamsa: AIInterpretationContext['panchanga']['ayanamsa'];
    isDayBirth: boolean | null;
  };
  upgrahas?: AIInterpretationContext['upgrahas'] extends infer T
    ? T extends object ? SanitizedUpgrahasFacts : never
    : never;
  dasha: SanitizedDashaFacts;
  strength: SanitizedStrengthFacts;
  yogas: SanitizedYogaFact[];
  doshas: SanitizedDoshaFact[];
  jaimini: SanitizedJaiminiFacts;
  ashtakavarga: AIInterpretationContext['ashtakavarga'];
  transits: SanitizedTransitFacts;
  candidateTimingSignals: SanitizedCandidateTimingSignal[];
  evidencePool: SanitizedEvidenceRecord[];
}

export interface SanitizedUpgrahaInfo {
  name: string;
  sanskritName: string;
  associatedPlanet: PlanetName;
  calculationType: 'SUN_DERIVED' | 'TIME_DERIVED';
  siderealLongitude: number;
  sign: AIInterpretationContext['ascendant']['sign'];
  signIndex: number;
  degreeInSign: number;
  formattedDegree: string;
  houseNumber: number;
  nakshatra: string;
  pada: number;
}

export interface SanitizedUpgrahasFacts {
  dhuma: SanitizedUpgrahaInfo;
  vyatipata: SanitizedUpgrahaInfo;
  parivesha: SanitizedUpgrahaInfo;
  indrachapa: SanitizedUpgrahaInfo;
  upaketu: SanitizedUpgrahaInfo;
  mandi: SanitizedUpgrahaInfo;
  gulika: SanitizedUpgrahaInfo;
  kala?: SanitizedUpgrahaInfo;
  mrityu?: SanitizedUpgrahaInfo;
  ardhaprahara?: SanitizedUpgrahaInfo;
  yamaghantaka?: SanitizedUpgrahaInfo;
  allUpgrahas: SanitizedUpgrahaInfo[];
}

type SanitizedChartWithoutHash = Omit<SanitizedCanonicalChartV1, 'chartContentHashSha256'>;

const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function parseIsoTimestamp(value: string, label: string): Date {
  const match = ISO_TIMESTAMP.exec(value);
  if (!match) {
    throw new SanitizedChartError('INVALID_TIMESTAMP', label + ' must be a complete ISO timestamp with explicit timezone.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[10] === undefined ? 0 : Number(match[10]);
  const offsetMinute = match[11] === undefined ? 0 : Number(match[11]);

  if (
    year < 1 || year > 9999 ||
    month < 1 || month > 12 ||
    day < 1 || day > daysInMonth(year, month) ||
    hour > 23 || minute > 59 || second > 59
  ) {
    throw new SanitizedChartError('INVALID_TIMESTAMP', label + ' contains an invalid calendar or clock value.');
  }

  if (match[8] !== 'Z' && (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0))) {
    throw new SanitizedChartError('INVALID_TIMESTAMP', label + ' contains an invalid UTC offset.');
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new SanitizedChartError('INVALID_TIMESTAMP', label + ' cannot be parsed.');
  }
  return new Date(timestamp);
}

function normalizeDate(value: Date | string, label: string): string {
  const parsed = value instanceof Date
    ? (Number.isNaN(value.getTime()) ? null : value)
    : parseIsoTimestamp(value, label);
  if (!parsed) {
    throw new SanitizedChartError('INVALID_TIMESTAMP', label + ' must be a valid Date.');
  }
  return parsed.toISOString();
}

function validateChartRefId(value: string): void {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
  const pattern = new RegExp('^(?:' + uuid + '|ch_' + uuid + ')$', 'i');
  if (!pattern.test(value)) {
    throw new SanitizedChartError('INVALID_CHART_REF', 'chartRefId must be a server-issued UUID or ch_-prefixed UUID.');
  }
}

function evaluationAgeYearsFloor(profile: BirthProfile, evaluationDateUtc: Date): number {
  const timezone = profile.timezone;
  let parts: Record<string, number> = {};
  try {
    for (const part of new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(evaluationDateUtc)) {
      if (part.type !== 'literal') parts[part.type] = Number(part.value);
    }
  } catch {
    throw new SanitizedChartError('INVALID_PROFILE_TIMEZONE', 'The source profile timezone is not a valid IANA timezone.');
  }

  const birthYear = profile.year;
  const birthMonth = profile.month;
  const birthDay = profile.day;
  if (
    !Number.isInteger(birthYear) || !Number.isInteger(birthMonth) ||
    !Number.isInteger(birthDay) || birthMonth < 1 || birthMonth > 12 ||
    birthDay < 1 || birthDay > daysInMonth(birthYear, birthMonth)
  ) {
    throw new SanitizedChartError('INVALID_BIRTH_DATE', 'The source profile birth date is invalid.');
  }

  let age = parts.year - birthYear;
  if (parts.month < birthMonth || (parts.month === birthMonth && parts.day < birthDay)) {
    age -= 1;
  }
  if (age < 0) {
    throw new SanitizedChartError('INVALID_EVALUATION_DATE', 'The evaluation date precedes the birth date.');
  }
  return age;
}

function mapDashaPeriod(period: AIInterpretationContext['dasha']['currentHierarchy']['mahadasha']): SanitizedDashaPeriod {
  return {
    level: period.level,
    lord: period.lord,
    ...(period.subLord !== undefined ? { subLord: period.subLord } : {}),
    ...(period.pratyantarLord !== undefined ? { pratyantarLord: period.pratyantarLord } : {}),
    startDateIso: period.startDateIso,
    endDateIso: period.endDateIso,
    durationYears: period.durationYears,
    path: period.path,
    ...(period.activeNow !== undefined ? { activeNow: period.activeNow } : {}),
  };
}

function periodOverlapsWindow(
  period: SanitizedDashaPeriod,
  window: RequestedWindowUtc | undefined,
): boolean {
  if (!window) return false;
  const from = Date.parse(window.fromUtc);
  const to = Date.parse(window.toUtc);
  const start = Date.parse(period.startDateIso);
  const end = Date.parse(period.endDateIso);
  return end > from && start < to;
}

function buildDashaFacts(
  dasha: VimshottariDashaFacts,
  requestedWindowUtc: RequestedWindowUtc | undefined,
): SanitizedDashaFacts {
  const currentMd = dasha.currentHierarchy.mahadasha;
  const currentAd = dasha.currentHierarchy.antardasha;
  const currentPd = dasha.currentHierarchy.pratyantardasha;
  const selectedMahadashas = dasha.mahadashas.filter((item) =>
    requestedWindowUtc
      ? periodOverlapsWindow(mapDashaPeriod(item.period), requestedWindowUtc)
      : item.period.path === currentMd.path,
  );

  const mahadashaTimeline = selectedMahadashas.map((item) => {
    const mdIsCurrent = item.period.path === currentMd.path;
    const antardashas = item.antardashas
      .filter((ad) =>
        requestedWindowUtc
          ? periodOverlapsWindow(mapDashaPeriod(ad.period), requestedWindowUtc)
          : mdIsCurrent,
      )
      .map((ad) => {
        const adIsCurrent = mdIsCurrent && ad.period.path === currentAd.path;
        const includePratyantardashas =
          requestedWindowUtc !== undefined
            ? true
            : adIsCurrent;
        return {
          period: mapDashaPeriod(ad.period),
          ...(includePratyantardashas
            ? {
                pratyantardashas: ad.pratyantardashas
                  .filter((pd) =>
                    requestedWindowUtc
                      ? periodOverlapsWindow(mapDashaPeriod(pd), requestedWindowUtc)
                      : pd.path === currentPd.path,
                  )
                  .map(mapDashaPeriod),
              }
            : {}),
        };
      });
    return {
      period: mapDashaPeriod(item.period),
      antardashas,
    };
  });

  if (mahadashaTimeline.length === 0) {
    throw new SanitizedChartError('DASHA_TIMELINE_UNAVAILABLE', 'No Dasha period overlaps the requested evaluation window.');
  }

  return {
    balanceAtBirth: {
      rulingLord: dasha.balanceAtBirth.rulingLord,
      balanceYears: dasha.balanceAtBirth.balanceYears,
      balanceMonths: dasha.balanceAtBirth.balanceMonths,
      balanceDays: dasha.balanceAtBirth.balanceDays,
      fullDurationYears: dasha.balanceAtBirth.fullDurationYears,
    },
    currentHierarchy: {
      mahadasha: mapDashaPeriod(currentMd),
      antardasha: mapDashaPeriod(currentAd),
      pratyantardasha: mapDashaPeriod(currentPd),
    },
    mahadashaTimeline,
  };
}

function mapUpgrahaInfo(info: NonNullable<AIInterpretationContext['upgrahas']>['dhuma']): SanitizedUpgrahaInfo {
  return {
    name: info.name,
    sanskritName: info.sanskritName,
    associatedPlanet: info.associatedPlanet,
    calculationType: info.calculationType,
    siderealLongitude: info.siderealLongitude,
    sign: info.sign,
    signIndex: info.signIndex,
    degreeInSign: info.degreeInSign,
    formattedDegree: info.formattedDegree,
    houseNumber: info.houseNumber,
    nakshatra: info.nakshatra,
    pada: info.pada,
  };
}

function mapUpgrahas(context: AIInterpretationContext): SanitizedUpgrahasFacts | undefined {
  const source = context.upgrahas;
  if (!source) return undefined;
  return {
    dhuma: mapUpgrahaInfo(source.dhuma),
    vyatipata: mapUpgrahaInfo(source.vyatipata),
    parivesha: mapUpgrahaInfo(source.parivesha),
    indrachapa: mapUpgrahaInfo(source.indrachapa),
    upaketu: mapUpgrahaInfo(source.upaketu),
    mandi: mapUpgrahaInfo(source.mandi),
    gulika: mapUpgrahaInfo(source.gulika),
    ...(source.kala ? { kala: mapUpgrahaInfo(source.kala) } : {}),
    ...(source.mrityu ? { mrityu: mapUpgrahaInfo(source.mrityu) } : {}),
    ...(source.ardhaprahara ? { ardhaprahara: mapUpgrahaInfo(source.ardhaprahara) } : {}),
    ...(source.yamaghantaka ? { yamaghantaka: mapUpgrahaInfo(source.yamaghantaka) } : {}),
    allUpgrahas: source.allUpgrahas.map(mapUpgrahaInfo),
  };
}

function mapPlanet(planet: PlanetPosition): SanitizedPlanetPosition {
  return {
    name: planet.name,
    sanskritName: planet.sanskritName,
    tropicalLongitude: planet.tropicalLongitude,
    siderealLongitude: planet.siderealLongitude,
    sign: planet.sign,
    signIndex: planet.signIndex,
    degreeInSign: planet.degreeInSign,
    formattedDegree: planet.formattedDegree,
    houseNumber: planet.houseNumber,
    nakshatra: planet.nakshatra,
    nakshatraNumber: planet.nakshatraNumber,
    nakshatraLord: planet.nakshatraLord,
    pada: planet.pada,
    speed: planet.speed,
    retrograde: planet.retrograde,
    combust: planet.combust,
    ...(planet.combustionLevel !== undefined ? { combustionLevel: planet.combustionLevel } : {}),
    dignity: planet.dignity,
    dignityScore: planet.dignityScore,
    signLord: planet.signLord,
    naturalRelationshipToLord: planet.naturalRelationshipToLord,
    ...(planet.retrogradeDignityModifier !== undefined
      ? { retrogradeDignityModifier: planet.retrogradeDignityModifier }
      : {}),
  };
}

function mapVargas(context: AIInterpretationContext): SanitizedCanonicalChartV1['vargas'] {
  const charts = {} as Record<VargaCode, SanitizedVargaChart>;
  for (const metadata of VARGA_METADATA_LIST) {
    const chart = context.vargas[metadata.code];
    if (!chart) {
      throw new SanitizedChartError(
        'VARGA_SET_INCOMPLETE',
        'AI v1.0 requires every divisional chart from the configured Shodashavarga set.',
      );
    }
    charts[metadata.code] = {
      code: chart.code,
      name: chart.name,
      sanskritName: chart.sanskritName,
      divisionNumber: chart.divisionNumber,
      ascendantSign: chart.ascendantSign,
      ascendantSignIndex: chart.ascendantSignIndex,
      planets: chart.planets.map((item) => ({
        planet: item.planet,
        sourceSign: item.sourceSign,
        vargaSign: item.vargaSign,
        vargaSignIndex: item.vargaSignIndex,
        degreeInVargaSign: item.degreeInVargaSign,
        houseNumber: item.houseNumber,
        dignity: item.dignity,
      })),
      ...(chart.specialAmshaNames
        ? { specialAmshaNames: { ...chart.specialAmshaNames } }
        : {}),
    };
  }
  return {
    ...charts,
    vargaConventions: { d60Method: D60_CONVENTION.name },
  };
}

function mapDashaTimeline(input: AIInterpretationContext['dasha']): SanitizedDashaFacts {
  return buildDashaFacts(input, undefined);
}

function mapStrength(context: AIInterpretationContext): SanitizedStrengthFacts {
  const full = context.strength.completeShadbala;
  const classicalPlanets: PlanetName[] = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
  if (!full || full.length !== classicalPlanets.length) {
    throw new SanitizedChartError('FULL_SHADBALA_REQUIRED', 'AI v1.0 requires complete classical Shadbala for Sun through Saturn.');
  }
  const byPlanet = new Map(full.map((item) => [item.planet, item]));
  if (classicalPlanets.some((planet) => !byPlanet.has(planet))) {
    throw new SanitizedChartError('FULL_SHADBALA_REQUIRED', 'Complete Shadbala is missing a required classical planet.');
  }

  const shadbala = classicalPlanets.map((planet) => {
    const item = byPlanet.get(planet)!;
    return {
      planet: item.planet,
      sthanaBala: item.sthanaBala,
      digBala: item.digBala,
      kalaBala: item.kalaBala,
      chestaBala: item.chestaBala,
      naisargikaBala: item.naisargikaBala,
      drikBala: item.drikBala,
      totalVirupas: item.totalVirupas,
      totalRupas: item.totalRupas,
      requiredVirupas: item.requiredVirupas,
      strengthRatio: item.strengthRatio,
      rank: item.rank,
      meetsClassicalMinimum: item.totalVirupas >= item.requiredVirupas,
      ...(item.ishtaPhala !== undefined ? { ishtaPhala: item.ishtaPhala } : {}),
      ...(item.kashtaPhala !== undefined ? { kashtaPhala: item.kashtaPhala } : {}),
      ...(item.subBreakdown !== undefined
        ? {
            subBreakdown: {
              ...(item.subBreakdown.sthana
                ? {
                    sthana: {
                      uccha: item.subBreakdown.sthana.uccha,
                      saptavargaja: item.subBreakdown.sthana.saptavargaja,
                      ojayugma: item.subBreakdown.sthana.ojayugma,
                      kendradi: item.subBreakdown.sthana.kendradi,
                      drekkana: item.subBreakdown.sthana.drekkana,
                    },
                  }
                : {}),
              ...(item.subBreakdown.dig
                ? {
                    dig: {
                      ...(item.subBreakdown.dig.weakPointLongitude !== undefined
                        ? { weakPointLongitude: item.subBreakdown.dig.weakPointLongitude }
                        : {}),
                      ...(item.subBreakdown.dig.distanceDegrees !== undefined
                        ? { distanceDegrees: item.subBreakdown.dig.distanceDegrees }
                        : {}),
                    },
                  }
                : {}),
              ...(item.subBreakdown.kala
                ? {
                    kala: {
                      natonnatha: item.subBreakdown.kala.natonnatha,
                      paksha: item.subBreakdown.kala.paksha,
                      ...(item.subBreakdown.kala.tribhaga !== undefined ? { tribhaga: item.subBreakdown.kala.tribhaga } : {}),
                      ...(item.subBreakdown.kala.varadhipati !== undefined ? { varadhipati: item.subBreakdown.kala.varadhipati } : {}),
                      ...(item.subBreakdown.kala.horadhipati !== undefined ? { horadhipati: item.subBreakdown.kala.horadhipati } : {}),
                      ...(item.subBreakdown.kala.ayana !== undefined ? { ayana: item.subBreakdown.kala.ayana } : {}),
                      ...(item.subBreakdown.kala.yuddha !== undefined ? { yuddha: item.subBreakdown.kala.yuddha } : {}),
                    },
                  }
                : {}),
              ...(item.subBreakdown.chesta
                ? {
                    chesta: {
                      ...(item.subBreakdown.chesta.chestaKendraDegrees !== undefined
                        ? { chestaKendraDegrees: item.subBreakdown.chesta.chestaKendraDegrees }
                        : {}),
                      ...(item.subBreakdown.chesta.isRetrograde !== undefined
                        ? { isRetrograde: item.subBreakdown.chesta.isRetrograde }
                        : {}),
                    },
                  }
                : {}),
              ...(item.subBreakdown.drik
                ? {
                    drik: {
                      ...(item.subBreakdown.drik.shubhaDrishti !== undefined
                        ? { shubhaDrishti: item.subBreakdown.drik.shubhaDrishti }
                        : {}),
                      ...(item.subBreakdown.drik.papaDrishti !== undefined
                        ? { papaDrishti: item.subBreakdown.drik.papaDrishti }
                        : {}),
                      ...(item.subBreakdown.drik.drishtiPinda !== undefined
                        ? { drishtiPinda: item.subBreakdown.drik.drishtiPinda }
                        : {}),
                    },
                  }
                : {}),
            },
          }
        : {}),
    } as SanitizedShadbalaFactor;
  });

  if (context.strength.bhavaBala.length !== 12 || context.strength.avasthas.length !== 9) {
    throw new SanitizedChartError('INCOMPLETE_STRENGTH_FACTS', 'AI v1.0 requires 12 Bhava Bala items and 9 Avastha items.');
  }

  return {
    primaryMethodology: 'classical_full',
    shadbala,
    bhavaBala: context.strength.bhavaBala.map((item) => ({
      houseNumber: item.houseNumber,
      sign: item.sign,
      lord: item.lord,
      bhavadhipatiBala: item.bhavadhipatiBala,
      bhavaDigBala: item.bhavaDigBala,
      bhavaDrishtiBala: item.bhavaDrishtiBala,
      totalVirupas: item.totalVirupas,
      totalRupas: item.totalRupas,
      rank: item.rank,
    })),
    avasthas: context.strength.avasthas.map((item) => ({
      planet: item.planet,
      baladi: item.baladi,
      jagradadi: item.jagradadi,
      deeptadi: item.deeptadi,
      functionalNature: item.functionalNature,
    })),
  };
}

function mapJaimini(context: AIInterpretationContext): SanitizedJaiminiFacts {
  const source: JaiminiFacts = context.jaimini;
  return {
    charaKarakas: source.charaKarakas.map((item) => ({
      role: item.role,
      planet: item.planet,
      degreeInSign: item.degreeInSign,
      formattedDegree: item.formattedDegree,
      sign: item.sign,
    })),
    atmakaraka: source.atmakaraka,
    ...(source.amatyakaraka !== undefined ? { amatyakaraka: source.amatyakaraka } : {}),
    ...(source.amatyakarakaDetails
      ? {
          amatyakarakaDetails: {
            planet: source.amatyakarakaDetails.planet,
            degreeInSign: source.amatyakarakaDetails.degreeInSign,
            formattedDegree: source.amatyakarakaDetails.formattedDegree,
            d1Sign: source.amatyakarakaDetails.d1Sign,
            d1House: source.amatyakarakaDetails.d1House,
            ...(source.amatyakarakaDetails.d9Sign !== undefined ? { d9Sign: source.amatyakarakaDetails.d9Sign } : {}),
            ...(source.amatyakarakaDetails.d9House !== undefined ? { d9House: source.amatyakarakaDetails.d9House } : {}),
            ...(source.amatyakarakaDetails.d10Sign !== undefined ? { d10Sign: source.amatyakarakaDetails.d10Sign } : {}),
            ...(source.amatyakarakaDetails.d10House !== undefined ? { d10House: source.amatyakarakaDetails.d10House } : {}),
          },
        }
      : {}),
    ...(source.karakaScheme !== undefined ? { karakaScheme: source.karakaScheme } : {}),
    karakamsaSign: source.karakamsaSign,
    karakamsaNavamshaSign: source.karakamsaNavamshaSign,
    ...(source.tenthFromKarakamsaNavamsha
      ? {
          tenthFromKarakamsaNavamsha: {
            sign: source.tenthFromKarakamsaNavamsha.sign,
            signIndex: source.tenthFromKarakamsaNavamsha.signIndex,
            occupants: [...source.tenthFromKarakamsaNavamsha.occupants],
          },
        }
      : {}),
    arudhaLagna: {
      sign: source.arudhaLagna.sign,
      houseNumber: source.arudhaLagna.houseNumber,
    },
    upapadaLagna: {
      sign: source.upapadaLagna.sign,
      houseNumber: source.upapadaLagna.houseNumber,
    },
    ...(source.rajyaPadaA10
      ? {
          rajyaPadaA10: {
            sign: source.rajyaPadaA10.sign,
            signIndex: source.rajyaPadaA10.signIndex,
            houseNumber: source.rajyaPadaA10.houseNumber,
          },
        }
      : {}),
  };
}

function mapTransitAspectKind(
  value: TransitAspectKind,
): SanitizedWesternAspect['aspectKind'] | SanitizedParashariAspect['aspectKind'] {
  switch (value) {
    case 'WESTERN_TRINE_120': return 'TRINE_120';
    case 'WESTERN_SQUARE_90': return 'SQUARE_90';
    case 'WESTERN_SEXTILE_60': return 'SEXTILE_60';
    case 'WESTERN_OPPOSITION_180': return 'OPPOSITION_180';
    default: return value;
  }
}

function mapTransits(context: AIInterpretationContext, includeWesternOverlay: boolean): SanitizedTransitFacts {
  const source = context.transits;
  return {
    queryDateIso: source.queryDateIso,
    planets: source.planets.map((planet) => ({
      planet: planet.planet,
      siderealLongitude: planet.siderealLongitude,
      sign: planet.sign,
      degreeInSign: planet.degreeInSign,
      formattedDegree: planet.formattedDegree,
      retrograde: planet.retrograde,
      natalLagnaHouse: planet.natalLagnaHouse,
      chandraLagnaHouse: planet.chandraLagnaHouse,
      ashtakavargaBindus: planet.ashtakavargaBindus,
      parashariAspectsToNatal: planet.aspectsToNatal
        .filter((aspect) => aspect.type === 'PARASHARI')
        .map((aspect) => {
          if (aspect.houseDistance === undefined || aspect.houseDistance < 1 || aspect.houseDistance > 12) {
            throw new SanitizedChartError('INVALID_TRANSIT_ASPECT', 'Parashari aspect is missing a valid houseDistance.');
          }
          const aspectKind = mapTransitAspectKind(aspect.aspectKind);
          if (String(aspectKind).startsWith('WESTERN_')) {
            throw new SanitizedChartError('INVALID_TRANSIT_ASPECT', 'Parashari aspect has a Western aspect kind.');
          }
          return {
            natalPlanet: aspect.natalPlanet,
            type: 'PARASHARI' as const,
            aspectKind: aspectKind as SanitizedParashariAspect['aspectKind'],
            houseDistance: aspect.houseDistance,
          };
        }),
      ...(includeWesternOverlay
        ? {
            westernOptionalAspectsToNatal: planet.aspectsToNatal
              .filter((aspect) => aspect.type === 'WESTERN_OPTIONAL')
              .map((aspect) => {
                const aspectKind = mapTransitAspectKind(aspect.aspectKind);
                if (!String(aspectKind).match(/^(TRINE_120|SQUARE_90|SEXTILE_60|OPPOSITION_180)$/)) {
                  throw new SanitizedChartError('INVALID_TRANSIT_ASPECT', 'Western optional aspect has a Parashari aspect kind.');
                }
                return {
                  natalPlanet: aspect.natalPlanet,
                  type: 'WESTERN_OPTIONAL' as const,
                  aspectKind: aspectKind as SanitizedWesternAspect['aspectKind'],
                  ...(aspect.orbDegrees !== undefined ? { orbDegrees: aspect.orbDegrees } : {}),
                };
              }),
          }
        : {}),
    })),
    ...(source.solarIngress
      ? {
          solarIngress: {
            timestampUtc: source.solarIngress.timestampUtc,
            targetSign: source.solarIngress.targetSign,
          },
        }
      : {}),
    sadeSati: {
      active: source.sadeSati.active,
      phase: source.sadeSati.phase,
      saturnSign: source.sadeSati.saturnSign,
      moonSign: source.sadeSati.moonSign,
    },
  };
}

function safeSelectorSegment(value: string, label: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new SanitizedChartError('INVALID_EVIDENCE_SELECTOR', 'Invalid ' + label + ' segment in evidence path.');
  }
  return value;
}

function mapEvidenceFactPath(record: EvidenceRecord): string {
  const path = record.factPath;
  let match: RegExpExecArray | null;

  switch (record.ruleReferenceCode as EvidenceRuleReferenceCode) {
    case 'EPHEMERIS_PROVIDER_CONTRACT':
      if (path === 'ephemeris.source') return '/calculationManifest/engineName';
      break;
    case 'ASCENDANT_POSITION':
      if (path === 'chart.ascendant.siderealLongitude') return '/ascendant/siderealLongitude';
      break;
    case 'D1_PLANET_DIGNITY':
      match = /^chart\.d1\.planets\.([A-Za-z]+)$/.exec(path);
      if (match) return '/planets/by-name/' + safeSelectorSegment(match[1], 'planet');
      break;
    case 'VARGA_PLANET_PLACEMENT':
      match = /^vargas\.(D1|D2|D3|D4|D7|D9|D10|D12|D16|D20|D24|D27|D30|D40|D45|D60)\.planets\.([A-Za-z]+)$/.exec(path);
      if (match) return '/vargas/' + match[1] + '/planets/by-name/' + safeSelectorSegment(match[2], 'planet');
      break;
    case 'DASHA_ACTIVE_HIERARCHY':
      if (path === 'dasha.currentHierarchy') return '/dasha/currentHierarchy';
      break;
    case 'DASHA_PERIOD_BOUNDARY':
      match = /^dasha\.currentHierarchy\.(mahadasha|antardasha|pratyantardasha)\.(start|end)DateIso$/.exec(path);
      if (match) return '/dasha/currentHierarchy/' + match[1] + '/' + match[2] + 'DateIso';
      break;
    case 'YOGA_STRUCTURAL_PRESENCE':
      match = /^yogas\.([a-z0-9_-]+)\.present$/.exec(path);
      if (match) return '/yogas/by-id/' + safeSelectorSegment(match[1], 'yoga') + '/present';
      break;
    case 'ASHTAKAVARGA_SAV_TOTAL':
      if (path === 'ashtakavarga.sarvashtakavargaTotal') return '/ashtakavarga/sarvashtakavargaTotal';
      break;
    case 'GOCHARA_TRANSIT_POSITION':
      match = /^transits\.planets\.([A-Za-z]+)$/.exec(path);
      if (match) return '/transits/planets/by-name/' + safeSelectorSegment(match[1], 'transit planet');
      break;
    case 'UNKNOWN_EVENT_DATE_LIMITATION':
      if (path === 'timingSignals.unknown') return 'selector:timing:unknown-event-date';
      break;
    case 'SOLAR_INGRESS_BOUNDARY':
      if (path === 'transits.solarIngress.timestampUtc') return '/transits/solarIngress/timestampUtc';
      break;
    case 'JAIMINI_ATMAKARAKA':
      if (path === 'jaimini.atmakaraka') return '/jaimini/atmakaraka';
      break;
    case 'SHADBALA_CLASSICAL_TOTAL':
      match = /^strength\.completeShadbala\.([A-Za-z]+)\.totalVirupas$/.exec(path);
      if (match) return '/strength/shadbala/by-planet/' + safeSelectorSegment(match[1], 'strength planet') + '/totalVirupas';
      break;
    case 'COMPLETE_SHADBALA_AVAILABILITY':
      if (path === 'strength.completeShadbala.available') return '/strength/shadbala/availability';
      break;
    case 'BHAVA_BALA_TOTAL':
      match = /^strength\.bhavaBala\.([1-9]|1[0-2])\.totalVirupas$/.exec(path);
      if (match) return '/strength/bhavaBala/by-house/' + match[1] + '/totalVirupas';
      break;
    case 'CHALIT_PLANET_PLACEMENT':
      match = /^chalit\.planets\.([A-Za-z]+)$/.exec(path);
      if (match) return '/chalit/planets/by-name/' + safeSelectorSegment(match[1], 'Chalit planet');
      break;
    case 'DOSHA_STRUCTURAL_STATUS':
      match = /^doshas\.([a-z0-9_-]+)$/.exec(path);
      if (match) return '/doshas/by-id/' + safeSelectorSegment(match[1], 'Dosha');
      break;
    default:
      break;
  }

  throw new SanitizedChartError(
    'UNREGISTERED_EVIDENCE_SELECTOR',
    'Evidence code/path is not registered for SanitizedCanonicalChart v1.0.',
  );
}

function mapEvidence(record: EvidenceRecord): SanitizedEvidenceRecord {
  return {
    evidenceId: record.evidenceId,
    category: record.category,
    sourceSystem: record.sourceSystem,
    ruleReferenceCode: record.ruleReferenceCode,
    factPath: mapEvidenceFactPath(record),
    factValue: record.factValue,
  };
}

function omitHashExcludedFields(
  value: SanitizedChartWithoutHash | SanitizedCanonicalChartV1,
): Record<string, unknown> {
  const root: Record<string, unknown> = { ...value };
  delete root.chartContentHashSha256;
  delete root.chartRefId;
  delete root.generatedAtIso;

  const evaluationContext = { ...(value.evaluationContext as Record<string, unknown>) };
  delete evaluationContext.requestedWindowUtc;
  root.evaluationContext = evaluationContext;

  const calculationManifest = { ...(value.calculationManifest as Record<string, unknown>) };
  delete calculationManifest.computedAtUtcIso;
  root.calculationManifest = calculationManifest;

  return root;
}

export function hashSanitizedCanonicalChart(
  value: SanitizedChartWithoutHash | SanitizedCanonicalChartV1,
): string {
  const hashInput = omitHashExcludedFields(value);
  const canonicalJson = canonicalizeRfc8785(hashInput);
  return createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
}

export function sanitizeChartForAI(
  context: AIInterpretationContext,
  options: SanitizeChartForAIOptions,
): SanitizedCanonicalChartV1 {
  validateChartRefId(options.chartRefId);
  const evaluationDate = options.evaluationDateUtc;
  if (!(evaluationDate instanceof Date) || Number.isNaN(evaluationDate.getTime())) {
    throw new SanitizedChartError('INVALID_EVALUATION_DATE', 'evaluationDateUtc must be a valid Date.');
  }
  const evaluationDateUtc = evaluationDate.toISOString();
  const requestedWindowUtc = options.requestedWindowUtc
    ? {
        fromUtc: normalizeDate(options.requestedWindowUtc.fromUtc, 'requestedWindowUtc.fromUtc'),
        toUtc: normalizeDate(options.requestedWindowUtc.toUtc, 'requestedWindowUtc.toUtc'),
      }
    : undefined;
  if (requestedWindowUtc && Date.parse(requestedWindowUtc.fromUtc) >= Date.parse(requestedWindowUtc.toUtc)) {
    throw new SanitizedChartError('INVALID_REQUESTED_WINDOW', 'requestedWindowUtc.fromUtc must precede toUtc.');
  }

  const manifest = context.calculationManifest;
  if (!manifest) {
    throw new SanitizedChartError('CALCULATION_MANIFEST_REQUIRED', 'AI v1.0 requires a calculation manifest.');
  }
  if (!context.chalit) {
    throw new SanitizedChartError('CHALIT_REQUIRED', 'AI v1.0 requires the canonical Chalit chart.');
  }
  if (!context.vargas || VARGA_METADATA_LIST.some((metadata) => !context.vargas[metadata.code])) {
    throw new SanitizedChartError('VARGA_SET_INCOMPLETE', 'AI v1.0 requires all 16 divisional charts.');
  }
  if (context.planets.length !== 9 || context.houses.length !== 12) {
    throw new SanitizedChartError('CANONICAL_CHART_INCOMPLETE', 'AI v1.0 requires 9 planets and 12 houses.');
  }

  const base: SanitizedChartWithoutHash = {
    schemaVersion: '1.0',
    chartRefId: options.chartRefId,
    evaluationContext: {
      evaluationDateUtc,
      ageYearsFloor: evaluationAgeYearsFloor(context.birthProfile, evaluationDate),
      ...(options.includeGender === true && context.birthProfile.gender !== undefined
        ? { gender: context.birthProfile.gender }
        : {}),
      ...(requestedWindowUtc ? { requestedWindowUtc } : {}),
    },
    calculationManifest: {
      engineName: manifest.engineName,
      engineVersion: manifest.engineVersion,
      ephemerisDataset: manifest.ephemerisDataset,
      zodiacType: manifest.zodiacType,
      ayanamshaSystem: manifest.ayanamshaSystem,
      ayanamshaDegrees: manifest.ayanamshaDegrees,
      houseSystem: manifest.houseSystem,
      lunarNodeType: manifest.lunarNodeType,
      nutationApplied: manifest.nutationApplied,
      timeScaleUsed: manifest.timeScaleUsed,
      dashaYearDays: manifest.dashaYearDays,
      licenseComplianceMode: manifest.licenseComplianceMode,
    },
    ascendant: {
      tropicalLongitude: context.ascendant.tropicalLongitude,
      siderealLongitude: context.ascendant.siderealLongitude,
      sign: context.ascendant.sign,
      signIndex: context.ascendant.signIndex,
      degreeInSign: context.ascendant.degreeInSign,
      formattedDegree: context.ascendant.formattedDegree,
      nakshatra: context.ascendant.nakshatra,
      nakshatraNumber: context.ascendant.nakshatraNumber,
      nakshatraLord: context.ascendant.nakshatraLord,
      pada: context.ascendant.pada,
    },
    planets: context.planets.map(mapPlanet),
    houses: context.houses.map((house) => ({
      houseNumber: house.houseNumber,
      sign: house.sign,
      signIndex: house.signIndex,
      lord: house.lord,
      occupants: [...house.occupants],
      aspectingPlanets: [...house.aspectingPlanets],
    })),
    chalit: {
      bhavas: context.chalit.bhavas.map((item) => ({
        houseNumber: item.houseNumber,
        bhavaMadhya: item.bhavaMadhya,
        bhavaMadhyaFormatted: item.bhavaMadhyaFormatted,
        bhavaMadhyaSign: item.bhavaMadhyaSign,
        bhavaMadhyaSignIndex: item.bhavaMadhyaSignIndex,
        aarambhSandhi: item.aarambhSandhi,
        aarambhSandhiFormatted: item.aarambhSandhiFormatted,
        viramSandhi: item.viramSandhi,
        viramSandhiFormatted: item.viramSandhiFormatted,
        occupants: [...item.occupants],
        spanDegrees: item.spanDegrees,
      })),
      planets: context.chalit.planets.map((item) => ({
        planet: item.planet,
        siderealLongitude: item.siderealLongitude,
        rashiHouse: item.rashiHouse,
        chalitHouse: item.chalitHouse,
        shifted: item.shifted,
        ...(item.shiftDirection !== undefined ? { shiftDirection: item.shiftDirection } : {}),
        awasiyaBalaShashtiamsha: item.awasiyaBalaShashtiamsha,
        awasiyaBalaPercent: item.awasiyaBalaPercent,
        bhavaHalf: item.bhavaHalf,
      })),
      midheaven: {
        longitude: context.chalit.midheaven.longitude,
        sign: context.chalit.midheaven.sign,
        degreeInSign: context.chalit.midheaven.degreeInSign,
        formattedDegree: context.chalit.midheaven.formattedDegree,
      },
    },
    vargas: mapVargas(context),
    panchanga: {
      tithi: {
        number: context.panchanga.tithi.number,
        name: context.panchanga.tithi.name,
        paksha: context.panchanga.tithi.paksha,
        completedPercent: context.panchanga.tithi.completedPercent,
      },
      vara: {
        number: context.panchanga.vara.number,
        name: context.panchanga.vara.name,
        rulingPlanet: context.panchanga.vara.rulingPlanet,
      },
      nakshatra: {
        number: context.panchanga.nakshatra.number,
        name: context.panchanga.nakshatra.name,
        lord: context.panchanga.nakshatra.lord,
        pada: context.panchanga.nakshatra.pada,
        completedPercent: context.panchanga.nakshatra.completedPercent,
      },
      yoga: {
        number: context.panchanga.yoga.number,
        name: context.panchanga.yoga.name,
      },
      karana: {
        number: context.panchanga.karana.number,
        name: context.panchanga.karana.name,
        type: context.panchanga.karana.type,
      },
      ayanamsa: {
        type: context.panchanga.ayanamsa.type,
        valueDegrees: context.panchanga.ayanamsa.valueDegrees,
        formatted: context.panchanga.ayanamsa.formatted,
      },
      isDayBirth: context.panchanga.isDayBirth ?? null,
    },
    ...(mapUpgrahas(context) ? { upgrahas: mapUpgrahas(context)! } : {}),
    dasha: buildDashaFacts(context.dasha, requestedWindowUtc),
    strength: mapStrength(context),
    yogas: context.yogas.map((yoga) => ({
      id: yoga.id,
      name: yoga.name,
      category: yoga.category,
      present: yoga.present,
      formingPlanets: [...yoga.formingPlanets],
      housesInvolved: [...yoga.housesInvolved],
      structuralRuleCode: 'YOGA_' + yoga.id.toUpperCase(),
      sourceReferenceCode: yoga.bphsReference,
      ...(yoga.interpretationStatus !== undefined ? { interpretationStatus: yoga.interpretationStatus } : {}),
      ...(yoga.schoolDependent !== undefined ? { schoolDependent: yoga.schoolDependent } : {}),
    })),
    doshas: context.doshas.map((dosha) => ({
      id: dosha.id,
      name: dosha.name,
      present: dosha.present,
      structuralConditionCode: 'DOSHA_' + dosha.id.toUpperCase(),
      mitigationCodes: [...dosha.mitigationCodes],
      ...(dosha.schoolDependent !== undefined ? { schoolDependent: dosha.schoolDependent } : {}),
      ...(dosha.interpretationStatus !== undefined ? { interpretationStatus: dosha.interpretationStatus } : {}),
    })),
    jaimini: mapJaimini(context),
    ashtakavarga: {
      bav: Object.fromEntries(
        Object.entries(context.ashtakavarga.bav).map(([planet, values]) => [planet, [...values]]),
      ) as AIInterpretationContext['ashtakavarga']['bav'],
      sav: [...context.ashtakavarga.sav],
      sarvashtakavargaTotal: context.ashtakavarga.sarvashtakavargaTotal,
      strongSigns: [...context.ashtakavarga.strongSigns],
      averageSigns: [...context.ashtakavarga.averageSigns],
      weakSigns: [...context.ashtakavarga.weakSigns],
    },
    transits: mapTransits(context, options.includeWesternOverlay === true),
    candidateTimingSignals: context.timingSignals.map((signal) => ({
      id: signal.id,
      domain: signal.domain,
      precision: signal.precision,
      ...(signal.exactTimestampUtc !== undefined ? { exactTimestampUtc: signal.exactTimestampUtc } : {}),
      ...(signal.windowStartIso !== undefined ? { windowStartIso: signal.windowStartIso } : {}),
      ...(signal.windowEndIso !== undefined ? { windowEndIso: signal.windowEndIso } : {}),
      confluenceBasis: signal.confluenceBasis,
      evidenceIds: [...signal.evidenceIds],
      candidateOnly: true,
    })),
    evidencePool: context.evidencePool.map(mapEvidence),
  };

  const chartContentHashSha256 = hashSanitizedCanonicalChart(base);
  return { ...base, chartContentHashSha256 };
}

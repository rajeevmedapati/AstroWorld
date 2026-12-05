import type { BirthProfile } from '../../../shared/index.ts';

export interface AstrologyComputeValidationIssue {
  path: string;
  code:
    | 'INVALID_OBJECT'
    | 'UNKNOWN_FIELD'
    | 'REQUIRED'
    | 'INVALID_STRING'
    | 'INVALID_INTEGER'
    | 'OUT_OF_RANGE'
    | 'INVALID_DATE'
    | 'INVALID_TIMEZONE'
    | 'INVALID_ENUM'
    | 'INVALID_TIMESTAMP';
}

export type AstrologyComputeRequestResult =
  | {
      ok: true;
      profile: BirthProfile;
      evaluationDate: Date;
    }
  | {
      ok: false;
      issues: AstrologyComputeValidationIssue[];
    };

const ROOT_FIELDS = new Set(['profile', 'evaluationDate']);
const PROFILE_FIELDS = new Set([
  'name',
  'year',
  'month',
  'day',
  'hour',
  'minute',
  'second',
  'latitude',
  'longitude',
  'timezone',
  'cityName',
  'gender',
]);
const GENDERS = new Set(['male', 'female', 'other']);
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const RFC3339_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

type UnknownRecord = Record<string, unknown>;

function isPlainRecord(value: unknown): value is UnknownRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leapYear ? 29 : 28;
  }

  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function isCalendarDate(year: number, month: number, day: number): boolean {
  return (
    Number.isInteger(year) &&
    year >= 1 &&
    year <= 9999 &&
    Number.isInteger(month) &&
    month >= 1 &&
    month <= 12 &&
    Number.isInteger(day) &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

function hasValidText(
  value: unknown,
  maxLength: number,
): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim().length <= maxLength &&
    !CONTROL_CHARACTERS.test(value)
  );
}

function isIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function isFiniteInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function isValidTimeZone(value: unknown): value is string {
  if (!hasValidText(value, 64)) return false;

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

function parseEvaluationDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;

  const match = RFC3339_TIMESTAMP.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const zone = match[8];
  const offsetHour = match[10] === undefined ? 0 : Number(match[10]);
  const offsetMinute = match[11] === undefined ? 0 : Number(match[11]);

  if (
    !isCalendarDate(year, month, day) ||
    !isIntegerInRange(hour, 0, 23) ||
    !isIntegerInRange(minute, 0, 59) ||
    !isIntegerInRange(second, 0, 59)
  ) {
    return null;
  }

  if (
    zone !== 'Z' &&
    (!isIntegerInRange(offsetHour, 0, 14) ||
      !isIntegerInRange(offsetMinute, 0, 59) ||
      (offsetHour === 14 && offsetMinute !== 0))
  ) {
    return null;
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;

  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseAstrologyComputeRequest(
  value: unknown,
  now: Date = new Date(),
): AstrologyComputeRequestResult {
  const issues: AstrologyComputeValidationIssue[] = [];
  const addIssue = (
    path: string,
    code: AstrologyComputeValidationIssue['code'],
  ): void => {
    if (issues.length < 32) issues.push({ path, code });
  };

  if (!isPlainRecord(value)) {
    return {
      ok: false,
      issues: [{ path: 'body', code: 'INVALID_OBJECT' }],
    };
  }

  for (const key of Object.keys(value)) {
    if (!ROOT_FIELDS.has(key)) addIssue(key, 'UNKNOWN_FIELD');
  }

  const rawProfile = value.profile;
  if (!isPlainRecord(rawProfile)) {
    addIssue('profile', 'REQUIRED');
  } else {
    for (const key of Object.keys(rawProfile)) {
      if (!PROFILE_FIELDS.has(key)) addIssue(`profile.${key}`, 'UNKNOWN_FIELD');
    }
  }

  if (issues.length > 0 || !isPlainRecord(rawProfile)) {
    return { ok: false, issues };
  }

  const name = rawProfile.name;
  const year = rawProfile.year;
  const month = rawProfile.month;
  const day = rawProfile.day;
  const hour = rawProfile.hour;
  const minute = rawProfile.minute;
  const second = rawProfile.second;
  const latitude = rawProfile.latitude;
  const longitude = rawProfile.longitude;
  const timezone = rawProfile.timezone;
  const cityName = rawProfile.cityName;
  const gender = rawProfile.gender;

  if (!hasValidText(name, 120)) addIssue('profile.name', 'INVALID_STRING');
  if (!isIntegerInRange(year, 1, 9999)) addIssue('profile.year', 'INVALID_INTEGER');
  if (!isIntegerInRange(month, 1, 12)) addIssue('profile.month', 'OUT_OF_RANGE');
  if (!isIntegerInRange(day, 1, 31)) addIssue('profile.day', 'OUT_OF_RANGE');
  if (!isIntegerInRange(hour, 0, 23)) addIssue('profile.hour', 'OUT_OF_RANGE');
  if (!isIntegerInRange(minute, 0, 59)) addIssue('profile.minute', 'OUT_OF_RANGE');
  if (second !== undefined && !isIntegerInRange(second, 0, 59)) {
    addIssue('profile.second', 'OUT_OF_RANGE');
  }
  if (!isFiniteInRange(latitude, -90, 90)) {
    addIssue('profile.latitude', 'OUT_OF_RANGE');
  }
  if (!isFiniteInRange(longitude, -180, 180)) {
    addIssue('profile.longitude', 'OUT_OF_RANGE');
  }
  if (!isValidTimeZone(timezone)) addIssue('profile.timezone', 'INVALID_TIMEZONE');

  if (typeof year === 'number' && typeof month === 'number' && typeof day === 'number') {
    if (!isCalendarDate(year, month, day)) {
      addIssue('profile.day', 'INVALID_DATE');
    }
  }

  if (cityName !== undefined && !hasValidText(cityName, 120)) {
    addIssue('profile.cityName', 'INVALID_STRING');
  }
  if (gender !== undefined && (typeof gender !== 'string' || !GENDERS.has(gender))) {
    addIssue('profile.gender', 'INVALID_ENUM');
  }

  const evaluationDate =
    value.evaluationDate === undefined
      ? now
      : parseEvaluationDate(value.evaluationDate);

  if (value.evaluationDate !== undefined && evaluationDate === null) {
    addIssue('evaluationDate', 'INVALID_TIMESTAMP');
  }
  if (Number.isNaN(evaluationDate?.getTime() ?? Number.NaN)) {
    addIssue('evaluationDate', 'INVALID_TIMESTAMP');
  }

  if (issues.length > 0 || evaluationDate === null) {
    return { ok: false, issues };
  }

  const profile: BirthProfile = {
    name: (name as string).trim(),
    year: year as number,
    month: month as number,
    day: day as number,
    hour: hour as number,
    minute: minute as number,
    latitude: latitude as number,
    longitude: longitude as number,
    timezone: (timezone as string).trim(),
    ...(second !== undefined ? { second: second as number } : {}),
    ...(cityName !== undefined ? { cityName: (cityName as string).trim() } : {}),
    ...(gender !== undefined
      ? { gender: gender as BirthProfile['gender'] }
      : {}),
  };

  return { ok: true, profile, evaluationDate };
}

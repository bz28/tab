import type { Instant, LocalDate, Row } from "./types";

/**
 * A time zone, passed in by the caller (the ledger never reads the machine's).
 * `offsetMinutes` is local time minus UTC at a moment, e.g. -300 for New York
 * in winter. The app may build one from `Intl`; the ledger ships two below.
 */
export interface TimeZone {
  name: string;
  offsetMinutes(utcSeconds: number): number;
}

export const UTC: TimeZone = { name: "UTC", offsetMinutes: () => 0 };

const DAY = 86_400;

// Days since 1970-01-01 for a civil date, and back (Howard Hinnant's algorithms).
function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468;
}

function civilFromDays(days: number): [number, number, number] {
  const z = days + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return [era * 400 + yoe + (m <= 2 ? 1 : 0), m, d];
}

/** Day of the month of the `nth` Sunday (1-based) of month `m` in year `y`. */
function nthSunday(y: number, m: number, nth: number): number {
  const weekday = (daysFromCivil(y, m, 1) + 4) % 7; // 1970-01-01 was a Thursday (4); Sunday is 0
  return 1 + ((7 - weekday) % 7) + (nth - 1) * 7;
}

/**
 * America/New_York under the US rules in force since 2007: daylight time
 * (UTC-4) from 2am on the second Sunday of March to 2am on the first Sunday
 * of November, standard time (UTC-5) otherwise.
 */
export const NEW_YORK: TimeZone = {
  name: "America/New_York",
  offsetMinutes(utcSeconds) {
    const [y] = civilFromDays(Math.floor(utcSeconds / DAY));
    // 2am EST = 07:00 UTC; 2am EDT = 06:00 UTC.
    const start = daysFromCivil(y, 3, nthSunday(y, 3, 2)) * DAY + 7 * 3600;
    const end = daysFromCivil(y, 11, nthSunday(y, 11, 1)) * DAY + 6 * 3600;
    return utcSeconds >= start && utcSeconds < end ? -240 : -300;
  },
};

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|([+-])(\d{2}):?(\d{2}))$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const int = (s: string | undefined): number => (s === undefined ? 0 : parseInt(s, 10));

/** Seconds since 1970-01-01 UTC. Throws on a malformed instant: bad data must never date a row silently. */
export function utcSeconds(instant: Instant): number {
  const m = INSTANT.exec(instant);
  const inRange = m && isLocalDate(`${m[1]}-${m[2]}-${m[3]}`) && int(m[4]) < 24 && int(m[5]) < 60 && int(m[6]) < 60 && int(m[9]) < 24 && int(m[10]) < 60;
  if (!m || !inRange) throw new Error(`Not an ISO instant: ${instant}`);
  const offset = m[7] === "Z" ? 0 : (m[8] === "-" ? -1 : 1) * (int(m[9]) * 60 + int(m[10]));
  const local = daysFromCivil(int(m[1]), int(m[2]), int(m[3])) * DAY + int(m[4]) * 3600 + int(m[5]) * 60 + int(m[6]);
  return local - offset * 60;
}

const pad = (n: number, width: number): string => String(n).padStart(width, "0");

/** The calendar day `instant` falls on in `tz`. */
export function localDate(instant: Instant, tz: TimeZone): LocalDate {
  const utc = utcSeconds(instant);
  const [y, m, d] = civilFromDays(Math.floor((utc + tz.offsetMinutes(utc) * 60) / DAY));
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** True for a well-formed `YYYY-MM-DD`. */
export function isLocalDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = civilFromDays(daysFromCivil(int(m[1]), int(m[2]), int(m[3])));
  return y === int(m[1]) && mo === int(m[2]) && d === int(m[3]);
}

/**
 * The day a row counts on: when you made the purchase (authorized), in your
 * time zone, not when the bank posted it. An 11:30pm Dec 31 charge that posts
 * Jan 2 counts in December.
 */
export function purchaseDate(row: Pick<Row, "authorizedAt" | "authorizedDate" | "postedDate">, tz: TimeZone): LocalDate {
  if (row.authorizedAt !== undefined) return localDate(row.authorizedAt, tz);
  return row.authorizedDate ?? row.postedDate;
}

/** Whole days from `a` to `b` (negative when `b` is earlier). Both must be `YYYY-MM-DD`. */
export function daysBetween(a: LocalDate, b: LocalDate): number {
  const day = (s: LocalDate) => {
    const m = DATE.exec(s);
    if (!m || !isLocalDate(s)) throw new Error(`Not a calendar day: ${s}`);
    return daysFromCivil(int(m[1]), int(m[2]), int(m[3]));
  };
  return day(b) - day(a);
}

/** The day `days` after `day` (before it, when negative). */
export function addDays(day: LocalDate, days: number): LocalDate {
  const m = DATE.exec(day);
  if (!m || !isLocalDate(day)) throw new Error(`Not a calendar day: ${day}`);
  const [y, mo, d] = civilFromDays(daysFromCivil(int(m[1]), int(m[2]), int(m[3])) + days);
  return `${pad(y, 4)}-${pad(mo, 2)}-${pad(d, 2)}`;
}

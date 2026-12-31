/**
 * Every date Tab shows, in one place. Calendar days (`YYYY-MM-DD`) read the
 * same on every screen: "Dec 2" this year, "Dec 2, 2025" any other year, and a
 * range names both years when they differ. "This year" is New York's, read
 * once on the server (`todayIn`) and passed down (`useToday` in the browser),
 * so the server's page and the browser's agree. No clock in here.
 */
import { localDate, NEW_YORK, type LocalDate } from "@tab/ledger";

/** Tab shows times in New York time, the zone the made-up December (and Ben) lives in. */
export const TIME_ZONE = "America/New_York";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (day: string) => day.split("-").map(Number) as [number, number, number];
const monthDay = (day: string) => {
  const [, m, d] = parts(day);
  return `${months[m - 1] ?? ""} ${d}`;
};
/** The day of the week of a calendar day, worked out from the day itself (no time zone can move it). */
const weekdayOf = (day: string) => {
  const [y, m, d] = parts(day);
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return weekdays[date.getUTCDay()] ?? "";
};

/** What year it is for these words: a year ("2026"), or null to always name the year. */
export type ThisYear = string | null;

/**
 * "Dec 2" for a calendar day, "Dec 2, 2025" when it isn't `thisYear` (or `thisYear` is null), and with
 * `weekday`, "Tue, Dec 2" and "Tue, Dec 2, 2025". The one way Tab writes a day.
 */
export function formatDay(day: string, thisYear: ThisYear, { weekday = false }: { weekday?: boolean } = {}): string {
  const year = day.slice(0, 4);
  const words = `${weekday ? `${weekdayOf(day)}, ` : ""}${monthDay(day)}`;
  return year === thisYear ? words : `${words}, ${year}`;
}

/**
 * Two days as a range: "Dec 1 – Dec 30" this year, "Jan 6 – Dec 30, 2025" in another, and both years when
 * they differ ("Nov 20, 2026 – Jan 2, 2027"). The same day twice is that day.
 */
export function formatRange(from: string, to: string, thisYear: ThisYear): string {
  if (from === to) return formatDay(from, thisYear);
  const fy = from.slice(0, 4);
  const ty = to.slice(0, 4);
  if (fy !== ty) return `${formatDay(from, null)} – ${formatDay(to, null)}`;
  return fy === thisYear ? `${monthDay(from)} – ${monthDay(to)}` : `${monthDay(from)} – ${monthDay(to)}, ${fy}`;
}

/** "December 2026" for a month (`YYYY-MM`, or any day in it). A month always names its year. */
export function formatMonth(month: string): string {
  return `${monthName(month)} ${parts(month)[0]}`;
}

/** "December" for a month (`YYYY-MM`, or any day in it), its name alone. */
export const monthName = (month: string) => longMonths[parts(month)[1] - 1] ?? "";

/** "Dec" for a month (`YYYY-MM`, or any day in it). */
export const shortMonth = (month: string) => months[parts(month)[1] - 1] ?? "";

const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit" });

/**
 * "Dec 28, 10:52 PM" for a moment (a sync, a change in history), in New York time, and "Dec 28, 2025,
 * 10:52 PM" when that day isn't `thisYear`.
 */
export function formatTime(iso: string, thisYear: ThisYear): string {
  const at = Object.fromEntries(timeFormat.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  const day = `${at.year}-${at.month}-${at.day}`;
  // Some ICU versions put a narrow no-break space before AM/PM; use a plain one.
  return `${formatDay(day, thisYear)}, ${at.hour}:${at.minute} ${at.dayPeriod}`.replace(/\u202f/g, " ");
}

/** Today in New York at `now` ("2026-12-31"): screens read the clock once, on the server, and pass it down. */
export const todayIn = (now: Date): LocalDate => localDate(now.toISOString(), NEW_YORK);

/** The year it is in New York at `now` ("2026"). */
export const yearIn = (now: Date): string => todayIn(now).slice(0, 4);

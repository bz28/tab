/** Tab shows times in New York time, the zone the made-up December (and Ben) lives in. */
export const TIME_ZONE = "America/New_York";

const syncTime = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "Dec 28, 10:52 PM": when an account last synced. */
export function formatSyncTime(iso: string): string {
  // Some ICU versions put a narrow no-break space before AM/PM; use a plain one.
  return syncTime.format(new Date(iso)).replace(/\u202f/g, " ");
}

const dayNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 2" for a calendar day (`YYYY-MM-DD`), with the year when it isn't `thisYear`. No clock, no time zone. */
export function formatDay(day: string, thisYear: string): string {
  const [year, month, date] = day.split("-");
  const name = `${dayNames[Number(month) - 1] ?? ""} ${Number(date)}`;
  return year === thisYear ? name : `${name}, ${year}`;
}

const yearFormat = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, year: "numeric" });

/** The year it is in New York at `now` ("2026"): screens read the clock once, on the server, and pass it down. */
export function yearIn(now: Date): string {
  return yearFormat.format(now);
}

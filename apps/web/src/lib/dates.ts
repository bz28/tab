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

import "server-only";

/**
 * The moment Tab's calendar reads: what day, month and year it is in New York (`todayIn`, `yearIn`). Every screen
 * and sheet asks here, never `new Date()` on its own, so there is one "today".
 *
 * Screen tests (e2e) set `TAB_E2E=1` and `TAB_E2E_NOW` (an ISO instant) to pin it to the made-up December, so the
 * same expectations hold whatever day the suite runs. The pin is honored only then: never on Vercel (`VERCEL_ENV`
 * is set on every Vercel build and function, preview and production alike), and never without the flag, so a
 * production server started without it always reads the real clock. Only the calendar is pinned: how long a sync
 * has run, when history was written and when a sign-in expires stay on the real clock.
 */
type Env = Record<string, string | undefined>;

/** An ISO instant with its zone ("2027-01-01T02:00:00.000Z", "2026-12-31T21:00:00-05:00"): nothing looser. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function calendarNow(env: Env = process.env, real: () => Date = () => new Date()): Date {
  if (env.VERCEL_ENV || env.TAB_E2E !== "1" || !env.TAB_E2E_NOW) return real();
  const pinned = new Date(env.TAB_E2E_NOW);
  // A pin that can't be read is a broken test setup: say so rather than quietly run on the real day.
  if (!INSTANT.test(env.TAB_E2E_NOW) || Number.isNaN(pinned.getTime())) throw new Error(`TAB_E2E_NOW is not an ISO instant: ${env.TAB_E2E_NOW}`);
  return pinned;
}

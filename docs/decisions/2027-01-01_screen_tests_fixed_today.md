# Screen tests run on one fixed "today" (2027-01-01)

**Decided by:** the orchestrator and the ux3 builder, 2027-01-01, when the year turned and main's screen tests started failing.

## Decision

Every screen test (Playwright) runs on the same "today": **Thu, Dec 31, 2026 at 9pm in New York** (already Jan 1 in UTC), the last evening of the made-up December (`apps/web/e2e/clock.ts`).

- **Server:** every screen asks one function what day it is, `calendarNow()` (`apps/web/src/lib/server/clock.ts`), never `new Date()` on its own. Playwright starts the app with `TAB_E2E=1` and `TAB_E2E_NOW=<that instant>`, and only then does `calendarNow()` return it.
- **Never in production:** the pin is ignored whenever `VERCEL_ENV` is set (every Vercel deployment, preview or production), and whenever `TAB_E2E` isn't exactly `1`. A pin that isn't an ISO instant with its zone fails loudly. Test case I6 pins all of this.
- **Browser:** each test's page gets the same instant (`page.clock.setFixedTime`). Timers still run.
- **Only the calendar is pinned:** what day, month and year it is. How long a sync has run, when history was written and when a sign-in ticket expires stay on the real clock, so nothing gets written "in the past".
  So a time written during the run (a failed sync, a history entry) is a real 2027 time, and the screen writes its year ("Jan 14, 2027, 10:00 AM"), as it would for any time outside this year. A test that checks such a time allows for the year. A sync or login read with a given moment reads the calendar at that same moment, so in production nothing changes.
- The fake Plaid server dates its rows from the same day.

## Why

The made-up December's rows have fixed dates. On the real calendar, Jan 1 made them "last year": dates gained their year ("Dec 28, 2026"), and main's tests that expect "Before Dec 1, a week before you connected" or "Everything from Dec 1 on is here" failed on every PR, whatever the PR changed. A test's answer must not depend on the day it runs. Pinning the calendar fixes that at the root. Writing every expectation relative to today instead would have meant rewriting the fixtures and most screen tests, and they would still change meaning near a month's or year's edge. 9pm New York on Dec 31 is also the edge T7's property test already pins, so the screen tests run on it too: this week is Sun Dec 27 to Sat Jan 2.

## Worked example

The suite runs on Jan 14, 2027. The server reads `calendarNow()` = 2027-01-01T02:00Z, so today is Dec 31, 2026 in New York. Activity's note reads "Before Dec 1, a week before you connected" (no year, since it's this year), and Home's Week is Dec 27 – Jan 2. On Vercel the same code reads the real Jan 14 even if `TAB_E2E_NOW` were set there by mistake.

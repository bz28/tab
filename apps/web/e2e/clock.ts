/**
 * The screen tests' one "today": Thu, Dec 31, 2026 at 9pm in New York (already Jan 1 in UTC), the last evening of the
 * made-up December, so its month reads as it always has whatever day the suite runs. The app's server reads it through
 * `calendarNow` (TAB_E2E=1 and TAB_E2E_NOW, set by playwright.config.ts on the servers it starts), and every page's
 * browser clock is set to the same instant (fixtures.ts). The same edge T7's property test pins.
 */
export const E2E_NOW = "2027-01-01T02:00:00.000Z";

/** That instant's day in New York (`YYYY-MM-DD`). */
export const E2E_TODAY = "2026-12-31";

/** What a server started for the screen tests needs in its environment to read that "today". */
export const E2E_CLOCK_ENV = { TAB_E2E: "1", TAB_E2E_NOW: E2E_NOW } as const;

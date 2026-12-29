import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import { mkdirSync } from "node:fs";

/**
 * Every e2e test gets a page that fails the test on any console error or
 * uncaught exception (a hydration mismatch included).
 */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, provide) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await provide(page);
    expect(errors, "console errors on the page").toEqual([]);
  },
});

export { expect };

export const isPhone = (testInfo: TestInfo) => testInfo.project.name === "phone";

/** Nothing on the screen is wider than it: no sideways scrolling on a phone. */
export async function expectFitsWidth(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "page is wider than the screen").toBeLessThanOrEqual(0);
}

/**
 * Attaches a full-page screenshot to the report. With UPDATE_DESIGN_SHOTS=1 it
 * also writes it to docs/design/, where the PR description embeds it.
 */
export async function screenshot(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({ fullPage: true, animations: "disabled" });
  await testInfo.attach(file, { body, contentType: "image/png" });
  if (process.env.UPDATE_DESIGN_SHOTS) {
    const dir = new URL("../../../docs/design/", import.meta.url);
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: new URL(file, dir).pathname, fullPage: true, animations: "disabled" });
  }
}

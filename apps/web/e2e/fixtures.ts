import { test as base, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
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

/** WCAG contrast between an element's text color and its own background color. */
export async function textContrast(locator: Locator) {
  return locator.evaluate(async (element) => {
    // Read the colors it settles on, not a frame of a color transition.
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
    const style = getComputedStyle(element);
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const luminance = (color: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(canvas.getImageData(0, 0, 1, 1).data.slice(0, 3), (v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [light, dark] = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
    return (light! + 0.05) / (dark! + 0.05);
  });
}

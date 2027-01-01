import { test as base, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { E2E_NOW } from "./clock";
import { seedAccounts } from "./seed-accounts";
import { addVirtualAuthenticator } from "./virtual-authenticator";

/**
 * Makes a fresh fake account with a simulated Face ID (the J1 flow) and leaves
 * the page signed in on Home. Returns the authenticator holding its passkey.
 * Sign-up is rate-limited (3 tries per 10 seconds from one address), so when
 * parallel workers hit the limit it waits it out and tries again (a test that
 * calls it on its own page expects a `/status of 429/` console error).
 */
export async function signUp(page: Page, email = `demo-${randomUUID()}@example.com`) {
  const authenticator = await addVirtualAuthenticator(page);
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await page.getByLabel("Name").fill("Demo");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Invite code").fill(process.env.SIGNUP_CODE ?? "");
  const create = page.getByRole("button", { name: "Continue with passkey" });
  const limited = page.getByRole("status").filter({ hasText: "Too many requests" });
  for (let attempt = 0; ; attempt++) {
    await create.click();
    const home = page.waitForURL((url) => url.pathname === "/").then(() => "home" as const);
    if ((await Promise.race([home, limited.waitFor().then(() => "limited" as const)])) === "home") break;
    if (attempt === 3) throw new Error("sign-up stayed rate-limited");
    await page.waitForTimeout(10_500);
  }
  return authenticator;
}

/**
 * Every e2e test gets a page signed in as a fake user (one account per worker,
 * made once with signUp, with the made-up December's three bank accounts;
 * opt out with `test.use({ signedIn: false })`), and a
 * page that fails the test on any console error or uncaught exception (a
 * hydration mismatch included).
 */
export const test = base.extend<{ page: Page; signedIn: boolean; expectedConsoleError: RegExp | null }, { workerEmail: string; workerAccount: string }>({
  signedIn: [true, { option: true }],
  /** Console errors a test causes on purpose (a refused request), so they don't fail it. */
  expectedConsoleError: [null, { option: true }],
  /** The worker's fake account's email (screens that need data load the made-up December into it). */
  workerEmail: [async ({}, provide) => provide(`demo-${randomUUID()}@example.com`), { scope: "worker" }],
  workerAccount: [
    async ({ browser, workerEmail }, provide, workerInfo) => {
      const file = join(workerInfo.project.outputDir, `.signed-in-${workerInfo.workerIndex}.json`);
      const context = await browser.newContext({ baseURL: workerInfo.project.use.baseURL ?? "" });
      const page = await context.newPage();
      await signUp(page, workerEmail);
      await seedAccounts(page);
      await context.storageState({ path: file });
      await context.close();
      await provide(file);
    },
    { scope: "worker", timeout: 60_000 },
  ],
  storageState: async ({ signedIn, workerAccount }, provide) => provide(signedIn ? workerAccount : undefined),
  page: async ({ page, expectedConsoleError }, provide) => {
    // The browser's clock reads the same "today" as the server (e2e/clock.ts); timers still run as usual.
    await page.clock.setFixedTime(new Date(E2E_NOW));
    const errors: string[] = [];
    page.on("console", (message) => {
      const text = message.text();
      const expected = expectedConsoleError?.test(text) ?? false;
      if (message.type() === "error" && !expected) errors.push(text);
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
  // A button or link whose label runs past its own edge (a pill that clips "… Touch ID").
  const spilled = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("button, a"))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || el.innerText.trim() === "") return false;
        // Each bit of the label's own text (not a pseudo-element's invisible tap area) against the box. Text inside
        // something that clips on purpose (a name that truncates with "…", screen-reader-only words) is skipped.
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          let clipped = false;
          for (let up = node.parentElement; up && up !== el; up = up.parentElement) {
            if (getComputedStyle(up).overflowX !== "visible") clipped = true;
          }
          if (clipped) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const text = range.getBoundingClientRect();
          if (text.width === 0) continue;
          if (text.left < box.left - 1 || text.right > box.right + 1) return true;
        }
        return false;
      })
      .map((el) => el.innerText.replace(/\s+/g, " ").trim().slice(0, 50)),
  );
  expect(spilled, "labels that run past their button's edge").toEqual([]);
}

/** Every amount on the page in the one money format: with its cents ("$200.00", never "$200" beside "$86.40"). */
export async function expectOneMoneyFormat(page: Page) {
  const amounts = await page.locator('[data-slot="money"]:visible').allInnerTexts();
  expect(amounts.filter((a) => !/\.\d{2}$/.test(a.trim())), "amounts without cents").toEqual([]);
}

/**
 * Attaches a full-page screenshot to the report. With UPDATE_DESIGN_SHOTS=1 it
 * also writes it to docs/design/, where the PR description embeds it.
 */
export async function screenshot(page: Page, testInfo: TestInfo, name: string, { fullPage = true } = {}) {
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({ fullPage, animations: "disabled" });
  await testInfo.attach(file, { body, contentType: "image/png" });
  if (process.env.UPDATE_DESIGN_SHOTS) {
    const dir = new URL("../../../docs/design/", import.meta.url);
    mkdirSync(dir, { recursive: true });
    writeFileSync(new URL(file, dir), body);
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

/**
 * Puts someone in a split ("Who was this for?", the people picker on the review card and the Split sheet), by
 * their whole name, unless they're in already: found through "Find someone", so it works wherever their face is.
 */
export async function putInSplit(page: Page, name: string) {
  const face = page.getByRole("list", { name: /^(People you split with most|Everyone)$/ }).getByRole("checkbox", { name: new RegExp(`^${name}( \\(\\d\\))?$`) });
  if ((await face.count()) > 0 && (await face.getAttribute("aria-checked")) === "true") return;
  await page.getByRole("searchbox", { name: "Find someone" }).fill(name);
  await page.getByRole("list", { name: /^People matching/ }).getByRole("checkbox", { name, exact: true }).click();
  await expect(face).toHaveAttribute("aria-checked", "true");
}

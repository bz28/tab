import type { Page } from "@playwright/test";

import { expect, expectFitsWidth, expectOneMoneyFormat, isPhone, runDecember, test, type DecemberIds } from "./december";

/**
 * J8, every screen at phone size, checked the same way: nothing wider than the
 * screen, nothing left under the bottom bar or a sheet's Save bar when you
 * scroll to the end, and on a touch screen every control at least 44px to
 * tap (Apple's minimum). A small control (an ⓘ, a name in a line) may grow
 * just its tap area, with the `hit` utility or a pseudo-element of its own.
 * Every amount shows its cents (one money format), and no button's label runs
 * past its edge.
 */

const screens = (d: DecemberIds): [string, string][] => [
  ["Home", "/"],
  ["Activity", "/activity"],
  ["To review", "/review"],
  ["a row", `/activity/${d.rows["tickets"]}`],
  ["money in", `/activity/${d.rows["venmo-alex-150"]}`],
  ["Split", `/activity/${d.rows["tickets"]}/split`],
  ["Link", `/activity/${d.rows["venmo-alex-160"]}/link`],
  ["a share", `/activity/${d.rows["tickets"]}/share/${d.people["alex"]}`],
  ["People", "/people"],
  ["a person", `/people/${d.people["alex"]}`],
  ["Accounts", "/accounts"],
  ["Categories", "/accounts/categories"],
  ["Insights", "/insights?p=month&from=2026-12-01"],
  ["Insights, a year", "/insights?p=year&from=2026-01-01"],
  ["a category in Insights", `/insights?p=month&from=2026-12-01&c=${d.categories["entertainment"]}`],
];

/** Every visible control whose tap area (its box, or a pseudo-element's) is under 44px either way. */
function smallTargets(page: Page) {
  return page.evaluate(() => {
    const MIN = 44 - 0.5;
    const area = (el: Element) => {
      const box = el.getBoundingClientRect();
      let [w, h] = [box.width, box.height];
      for (const pseudo of ["::before", "::after"]) {
        const style = getComputedStyle(el, pseudo);
        if (style.content === "none" || style.position !== "absolute") continue;
        w = Math.max(w, parseFloat(style.width) || 0);
        h = Math.max(h, parseFloat(style.height) || 0);
      }
      return { w, h };
    };
    const small: string[] = [];
    for (const el of Array.from(document.querySelectorAll('a, button, select, textarea, input:not([type="hidden"]), [role="radio"], [role="checkbox"]'))) {
      const box = el.getBoundingClientRect();
      // Only what you can tap: not hidden, and taking taps (Insights' month columns take none on a touch screen).
      if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden" || getComputedStyle(el).pointerEvents === "none" || !el.checkVisibility()) continue;
      // A checkbox's label takes the tap.
      const target = el.closest("label") ?? el;
      const { w, h } = area(target);
      if (w < MIN || h < MIN) {
        const name = (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText ?? el.tagName).replace(/\s+/g, " ").trim().slice(0, 40);
        small.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(w)}×${Math.round(h)}`);
      }
    }
    return small;
  });
}

/** At the end of the page, how far the last bit of content sits above the bars fixed to the bottom (negative: hidden under them). */
function roomAboveBars(page: Page) {
  return page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const all = Array.from(document.querySelectorAll<HTMLElement>("body *"));
    const bars = all.filter((e) => {
      const { position } = getComputedStyle(e);
      const box = e.getBoundingClientRect();
      return (position === "fixed" || position === "sticky") && box.height > 0 && box.bottom >= innerHeight - 2 && box.height < innerHeight / 2;
    });
    const top = Math.min(innerHeight, ...bars.map((b) => b.getBoundingClientRect().top));
    // What you can see of an element: a list that scrolls inside the page (the purchases a payback paid for) shows only
    // its own box, so what's scrolled out of it isn't content left under the bars.
    const visibleBottom = (e: HTMLElement) => {
      let bottom = e.getBoundingClientRect().bottom;
      for (let a = e.parentElement; a; a = a.parentElement) {
        if (/(auto|scroll|hidden)/.test(getComputedStyle(a).overflowY)) bottom = Math.min(bottom, a.getBoundingClientRect().bottom);
      }
      return bottom;
    };
    let bottom = 0;
    for (const e of Array.from(document.querySelectorAll<HTMLElement>("main *"))) {
      // Only what's drawn: a closed <details>' list still has boxes in Chromium, but nothing of it shows (Insights' months).
      if (e.children.length > 0 || bars.some((b) => b.contains(e)) || !e.checkVisibility()) continue;
      const box = e.getBoundingClientRect();
      if (box.height > 0) bottom = Math.max(bottom, visibleBottom(e));
    }
    return top - bottom;
  });
}

/**
 * Big amounts whose drawn glyphs (the serif "$" reaches well above its digits) leave their own line box, so they paint
 * over the tile, avatar or line above or below them. Measured from the font itself: where the browser puts the
 * baseline in the line box, and how far the text's ink reaches above and below it.
 */
function heroInkOutside(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const ctx = document.createElement("canvas").getContext("2d")!;
    return Array.from(document.querySelectorAll<HTMLElement>('.hero[data-slot="money"]'))
      .filter((el) => el.getBoundingClientRect().height > 0)
      .flatMap((el) => {
        const style = getComputedStyle(el);
        ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const m = ctx.measureText(el.innerText);
        const content = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
        const line = style.lineHeight === "normal" ? content : parseFloat(style.lineHeight);
        const baseline = (line - content) / 2 + m.fontBoundingBoxAscent;
        const height = el.getBoundingClientRect().height;
        const above = m.actualBoundingBoxAscent - baseline;
        const below = baseline + m.actualBoundingBoxDescent - height;
        return above > 0.5 || below > 0.5 ? [`${el.innerText}: ${Math.round(above)}px above, ${Math.round(below)}px below its line`] : [];
      });
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 every screen fits, ends above the bottom bar, draws big amounts inside their line, and (on a phone) every tap target is 44px, ${colorScheme}`, async ({ page, december }, testInfo) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme });
    for (const [name, path] of screens(december)) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1 }), name).toBeVisible();
      await expectFitsWidth(page);
      await expectOneMoneyFormat(page);
      if (isPhone(testInfo)) expect(await smallTargets(page), `${name}: controls under 44px`).toEqual([]);
      expect(await roomAboveBars(page), `${name}: content hidden under the bottom bars`).toBeGreaterThanOrEqual(0);
      expect(await heroInkOutside(page), `${name}: big amounts drawn over what's beside them`).toEqual([]);
    }
  });
}

test("J8 long names truncate or wrap without pushing anything off the screen", async ({ page, december, workerEmail }) => {
  test.setTimeout(120_000);
  // The same December again, with long names on Alex, Entertainment and the Sapphire card.
  const { stdout } = await runDecember(workerEmail, "--long-names");
  const d = JSON.parse(stdout) as DecemberIds;
  const long = "Alexandria Catherine Montgomery-Smithson";
  for (const [name, path] of screens(d)) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1 }), name).toBeVisible();
    await expectFitsWidth(page);
  }
  await page.goto(`/people/${d.people["alex"]}`);
  await expect(page.getByRole("heading", { level: 1, name: long })).toBeVisible();
  expect(december.people["alex"], "a fresh December, not the one the test started with").not.toBe(d.people["alex"]);
});

/** The two boxes side by side in a form: the same height and top, so their labels sit on one line. */
async function expectSideBySide(page: Page, form: string, first: string, second: string) {
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(second, { exact: true })).toBeVisible();
  // Both measured at once, once the sheet has finished sliding in. The amount's box is the bordered frame around its
  // input (the "$" sits inside it), the date's the input itself.
  const [a, b] = await dialog.evaluate(async (sheet, labels) => {
    await Promise.all(sheet.getAnimations({ subtree: true }).map((animation) => animation.finished));
    return labels.map((label) => {
      const input = sheet.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
      const box = (label === "Amount" ? input.parentElement! : input).getBoundingClientRect();
      return { top: Math.round(box.top), height: Math.round(box.height) };
    });
  }, [first, second]);
  expect(a, `${form}: ${first} and ${second} line up`).toEqual(b);
}

test("J8 Amount and Date sit on one line, in Add a payment and in Paid me back's Another way (Cash)", async ({ page, december }) => {
  await page.goto("/activity");
  await page.getByTestId("add-row").click();
  await expect(page.getByRole("dialog", { name: "Add a payment" })).toBeVisible();
  await expectSideBySide(page, "Add a payment", "Amount", "Date");

  await page.goto(`/people/${december.people["alex"]}`);
  await page.getByRole("button", { name: "Paid me back" }).click();
  // Another way, How Cash (its first choice).
  await page.getByRole("dialog").getByRole("radio", { name: "Another way" }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: "Cash" })).toHaveAttribute("aria-checked", "true");
  await expectSideBySide(page, "Cash", "Amount", "Date");
});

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
      if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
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
      if (e.children.length > 0 || bars.some((b) => b.contains(e))) continue;
      const box = e.getBoundingClientRect();
      if (box.height > 0) bottom = Math.max(bottom, visibleBottom(e));
    }
    return top - bottom;
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 every screen fits, ends above the bottom bar, and (on a phone) every tap target is 44px, ${colorScheme}`, async ({ page, december }, testInfo) => {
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

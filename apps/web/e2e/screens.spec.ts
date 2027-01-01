import { expect, expectFitsWidth, isPhone, screenshot, test, textContrast } from "./fixtures";

const screens = [
  { path: "/", heading: "Home", tab: "Home", shot: "home" },
  { path: "/activity", heading: "Activity", tab: "Activity", shot: "activity" },
  { path: "/insights", heading: "Insights", tab: "Insights", shot: "insights" },
  { path: "/people", heading: "People", tab: "People", shot: "people" },
  { path: "/accounts", heading: "Accounts", tab: "Accounts", shot: "accounts" },
  // Under Accounts on a phone; a place of its own in the laptop's sidebar (Y11).
  { path: "/accounts/categories", heading: "Categories", tab: "Accounts", laptopTab: "Categories", shot: "categories" },
] as const;

for (const screen of screens) {
  test(`J8 ${screen.heading} fits the screen, with the right tab current`, async ({ page }, testInfo) => {
    await page.goto(screen.path);
    await expect(page.getByRole("heading", { level: 1, name: screen.heading })).toBeVisible();

    // One navigation at a time: the bottom bar on a phone, the sidebar on a laptop.
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav).toHaveCount(1);
    // To review is its own place in the laptop's sidebar (with the queue's count); on a phone it's Home's bar.
    await expect(nav.getByRole("link")).toHaveText(
      isPhone(testInfo) ? ["Home", "Activity", "Insights", "People", "Accounts"] : ["Home", "To review", "Activity", "Insights", "Categories", "People", "Accounts"],
    );
    const tab = !isPhone(testInfo) && "laptopTab" in screen ? screen.laptopTab : screen.tab;
    await expect(nav.getByRole("link", { name: tab, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);

    const box = await nav.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error("navigation has no size");
    if (isPhone(testInfo)) {
      expect(box.y + box.height, "bottom bar sits on the bottom edge").toBeCloseTo(viewport.height, 0);
    } else {
      expect(box.x, "sidebar sits on the left").toBeLessThan(40);
    }

    await expectFitsWidth(page);
    await screenshot(page, testInfo, screen.shot);
  });
}

test("J8 every tab in the bar goes to its screen", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Activity", "Insights", "People", "Accounts", "Home"]) {
    await nav.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }
});

test("J8 every tap target in the main navigation is at least 40px tall", async ({ page }) => {
  await page.goto("/");
  for (const link of await page.getByRole("navigation", { name: "Main" }).getByRole("link").all()) {
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
  }
});

test("J8 the design system page shows every building block", async ({ page }, testInfo) => {
  await page.goto("/design");
  const badges = page.locator('[data-slot="row-badge"]');
  for (const badge of ["just me", "split 3", "not mine", "payback", "transfer", "pending", "$10.00 left"]) {
    await expect(badges.getByText(badge, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByText("−$86.40")).toBeVisible();
  await expect(page.getByText("+$150.00")).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "design-system");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`J8 every row badge is readable in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/design");
    const badges = await page.locator('[data-slot="row-badge"]').all();
    expect(badges.length).toBeGreaterThanOrEqual(7);
    for (const badge of badges) {
      expect(await textContrast(badge), await badge.innerText()).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("J8 a screen with nothing to load never flashes the Loading skeleton first", async ({ page }) => {
  // Record, from the first byte, whether the Loading state is ever on the page.
  await page.addInitScript(() => {
    const seen = () => document.querySelector('[data-slot="loading-state"]') !== null;
    const flags = window as unknown as { loadingSeen: boolean };
    flags.loadingSeen = false;
    new MutationObserver(() => {
      if (seen()) flags.loadingSeen = true;
    }).observe(document, { childList: true, subtree: true });
  });
  for (const screen of screens) {
    await page.goto(screen.path);
    await expect(page.getByRole("heading", { level: 1, name: screen.heading })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { loadingSeen: boolean }).loadingSeen), screen.path).toBe(false);
  }
});

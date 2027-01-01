import { readFileSync } from "node:fs";

import { E2E_NOW } from "./clock";
import { expect, expectFitsWidth, screenshot, signUp, test } from "./fixtures";

test.use({ signedIn: false });

test("J8 sign-in shows one passkey button, and sign-up asks for an invite code", async ({ page }, testInfo) => {
  await page.goto("/sign-in");
  // This month in New York, from the calendar's clock (pinned for screen tests to the made-up December's last evening).
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "America/New_York" }).format(new Date(E2E_NOW));
  await expect(page.getByRole("heading", { level: 1, name: `Know what ${month} really cost you.` })).toBeVisible();
  const button = page.getByRole("button", { name: "Sign in with Face ID / Touch ID" });
  await expect(button).toBeVisible();
  expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "sign-in");

  await page.getByRole("button", { name: "New here? Create an account" }).click();
  for (const field of ["Name", "Email", "Invite code"]) await expect(page.getByLabel(field)).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with passkey" })).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "sign-up");
  await page.getByRole("button", { name: "I already have an account" }).click();
  await expect(button).toBeVisible();
});

// J1 signs up on the watched page, so a rate-limited try (signUp retries) is expected.
test.describe(() => {
  test.use({ expectedConsoleError: /status of 429/ });

  test("J1 sign in with a simulated Face ID", async ({ page }) => {
    // Signed out, every app screen sends you to sign in.
    await page.goto("/accounts");
    await expect(page).toHaveURL(/\/sign-in$/);

    const authenticator = await signUp(page);
    expect(await authenticator.credentials()).toHaveLength(1);
    await expect(page.getByRole("navigation").first()).toBeVisible();

    // Signed in, /sign-in goes straight Home.
    await page.goto("/sign-in");
    await page.waitForURL((url) => url.pathname === "/");

    // Sign out, then back in with the same passkey.
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(/\/sign-in$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.getByRole("button", { name: "Sign in with Face ID / Touch ID" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await page.goto("/accounts");
    await expect(page).toHaveURL(/\/accounts$/);
  });
});

test.describe(() => {
  test.use({ expectedConsoleError: /status of (403|429)/ });

  test("J1 a wrong invite code makes no account", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "New here? Create an account" }).click();
    await page.getByLabel("Name").fill("Demo");
    await page.getByLabel("Email").fill("demo-wrong-code@example.com");
    await page.getByLabel("Invite code").fill("not-the-invite-code-0000");
    // Retried past sign-up's rate limit (3 tries per 10 seconds), which parallel tests can hit.
    await expect(async () => {
      await page.getByRole("button", { name: "Continue with passkey" }).click();
      await expect(page.getByRole("status")).toHaveText("That invite code isn't right", { timeout: 2_000 });
    }).toPass({ intervals: [11_000], timeout: 40_000 });
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});

test.describe("signed in", () => {
  test.use({ signedIn: true });

  test.describe(() => {
    test.use({ expectedConsoleError: /status of 500/ });

    test("J1 a sign-out that fails says so and stays signed in", async ({ page }) => {
      await page.route("**/api/auth/sign-out", (route) => route.fulfill({ status: 500, body: "{}" }));
      await page.goto("/accounts");
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "Couldn't sign out" })).toBeVisible();
      await expect(page).toHaveURL(/\/accounts$/);
    });
  });

  // The fixture itself: a console error nobody expected fails the test.
  test("an unexpected console error fails the test", async ({ page }) => {
    test.fail();
    await page.goto("/accounts");
    await page.evaluate(() => console.error("Failed to load resource: the server responded with a status of 429"));
  });
});

test("J8 the demo's sign-up steps name the buttons the screen shows", async ({ page }) => {
  const demo = readFileSync(new URL("../../../docs/demo.md", import.meta.url), "utf8");
  const section = demo.slice(demo.indexOf("## Sign up and sign in"), demo.indexOf("## Click through"));
  const taps = [...section.matchAll(/[Tt]ap \*\*(.+?)\*\*/g)].map((m) => m[1]!);
  expect(taps.length, "the steps name buttons").toBeGreaterThanOrEqual(3);
  await page.goto("/sign-in");
  const seen = new Set(await page.getByRole("button").allInnerTexts());
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await expect(page.getByLabel("Invite code")).toBeVisible();
  for (const name of await page.getByRole("button").allInnerTexts()) seen.add(name);
  expect(taps.filter((name) => !seen.has(name)), "buttons the demo names that aren't on the screen").toEqual([]);
});

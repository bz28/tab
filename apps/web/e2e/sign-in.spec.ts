import { expect, expectFitsWidth, screenshot, test } from "./fixtures";

// The screen only. J1 (sign in with a simulated Face ID, e2e/virtual-authenticator.ts)
// needs a database in the e2e run; see PR 2's notes.
test("J8 sign-in shows one passkey button, and sign-up asks for an invite code", async ({ page }, testInfo) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Tab" })).toBeVisible();
  const button = page.getByRole("button", { name: "Sign in with Face ID / Touch ID" });
  await expect(button).toBeVisible();
  expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "sign-in");

  await page.getByRole("button", { name: "New here? Create an account" }).click();
  for (const field of ["Name", "Email", "Invite code"]) await expect(page.getByLabel(field)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account with Face ID / Touch ID" })).toBeVisible();
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "sign-up");
  await page.getByRole("button", { name: "I have an account" }).click();
  await expect(button).toBeVisible();
});

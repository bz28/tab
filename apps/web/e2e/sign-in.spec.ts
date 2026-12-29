import { expect, expectFitsWidth, screenshot, test } from "./fixtures";

// The screen only: PR 2 wires the passkey, and J1 then signs in with a simulated Face ID.
test("J8 sign-in shows one passkey button", async ({ page }, testInfo) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Tab" })).toBeVisible();
  const button = page.getByRole("button", { name: "Sign in with Face ID / Touch ID" });
  await expect(button).toBeVisible();
  expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expectFitsWidth(page);
  await screenshot(page, testInfo, "sign-in");

  await button.click();
  await expect(page.getByRole("status")).toHaveText("Passkey sign-in isn't switched on yet.");
});

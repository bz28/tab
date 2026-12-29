import { glossary } from "../src/lib/glossary";
import { expect, isPhone, test } from "./fixtures";

test("J8 an ⓘ shows the term's one-line meaning: tap on a phone, hover on a laptop", async ({ page }, testInfo) => {
  await page.goto("/accounts");
  const tip = page.getByRole("button", { name: 'What "Plaid" means' });
  const meaning = page.getByText(glossary.plaid.meaning);

  if (isPhone(testInfo)) {
    await tip.tap();
    await expect(meaning).toBeVisible();
    await tip.tap();
    await expect(meaning).toBeHidden();
  } else {
    await tip.hover();
    await expect(meaning).toBeVisible();
    // A click while it's open from hovering keeps it open.
    await tip.click();
    await expect(meaning).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(meaning).toBeHidden();
  }
});

test("J8 the ⓘ opens from the keyboard too", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "keyboards are a laptop thing");
  await page.goto("/");
  const tip = page.getByRole("button", { name: 'What "Your spend" means' });
  await tip.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(glossary.yourSpend.meaning)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(glossary.yourSpend.meaning)).toBeHidden();
});

import type { Page } from "@playwright/test";

import { parseCents as parse } from "../src/lib/money";
import { expect, isPhone, screenshot, test } from "./december";

/** "$100.00" as cents. */
const parseCents = (text: string) => parse(text.trim()) ?? Number.NaN;

/**
 * The Paper redesign's new ways through (J9–J11): a sheet over To review's
 * card, sheets over the screen you opened them from, and asking a friend for
 * what they owe on Venmo. Each test on a fresh made-up December.
 */

test.describe.configure({ timeout: 90_000 });

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}


test("J9 a card's Pick other shares opens Link as a sheet over To review, and closing it comes back to the card", async ({ page, december }) => {
  await open(page, `/review?row=${december.rows["venmo-alex-160"]}`);
  await expect(page.getByTestId("review-card")).toContainText("Alex Chen paid you");
  await page.getByRole("link", { name: "Pick other shares" }).click();
  await page.waitForURL(/\/link/);
  const sheet = page.getByTestId("sheet");
  await expect(sheet.getByRole("heading", { level: 1, name: "Link" })).toBeVisible();
  // Underneath, the card is still there (the address is the sheet's).
  await expect(page.getByTestId("review-card")).toContainText("Alex Chen paid you");
  await page.keyboard.press("Escape");
  await page.waitForURL((url) => url.pathname === "/review");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("review-card"), "still waiting: opening Link changes nothing on its own").toContainText("Alex Chen paid you");
});

test("J10 from a row, Split is a sheet over it (a side panel on a laptop), and Back returns to the row", async ({ page, december }, testInfo) => {
  await open(page, `/activity/${december.rows["tickets"]}`);
  await page.getByRole("link", { name: "Split", exact: true }).click();
  await page.waitForURL(/\/split/);
  const sheet = page.getByTestId("sheet");
  await expect(sheet.getByRole("heading", { level: 1, name: "Split" })).toBeVisible();
  // Tap a face: Jordan joins, and the even split is worked out by the server as you go.
  await sheet.getByRole("button", { name: "Jordan Lee: not in it" }).click();
  await expect(sheet.getByRole("button", { name: "Jordan Lee: in it" })).toBeVisible();
  await expect(sheet.getByTestId("split-line").filter({ hasText: "Jordan Lee" })).toBeVisible();
  const box = await sheet.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("no sheet");
  if (isPhone(testInfo)) expect(box.y + box.height, "a bottom sheet").toBeCloseTo(viewport.height, 0);
  else expect(box.x + box.width, "a side panel on the right").toBeCloseTo(viewport.width, 0);
  await screenshot(page, testInfo, "sheet-split", { fullPage: false });
  await sheet.getByRole("link", { name: "Back" }).click();
  await page.waitForURL(/\/activity\/[^/?]+$/);
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Ticketmaster" })).toBeVisible();
});

test("J11 a friend's card asks for what they owe on Venmo, prefilled; no username, no button", async ({ page, december }) => {
  await open(page, `/people/${december.people["alex"]}`);
  const owes = await page.getByTestId("card-owes-you").locator('[data-slot="money"]').innerText();
  const request = page.getByTestId("venmo-request");
  await expect(request).toHaveText(`Request ${owes} on Venmo`);
  const url = new URL((await request.getAttribute("href")) ?? "");
  expect(url.origin).toBe("https://venmo.com");
  expect(url.searchParams.get("txn")).toBe("charge");
  expect(url.searchParams.get("recipients")).toBe("alex-chen-example");
  expect(`$${url.searchParams.get("amount")}`).toBe(owes);
  await open(page, `/people/${december.people["jordan"]}`);
  await expect(page.getByTestId("person-card")).toBeVisible();
  await expect(page.getByTestId("venmo-request")).toHaveCount(0);
});

test("J12 Home's Owed to you: a row per friend with what it's for, the exact amount and Remind; each opens their card", async ({ page, december }) => {
  await open(page, "/");
  const owed = page.getByRole("list", { name: "Who owes you" });
  const rows = owed.getByTestId("owed-row");
  expect(await rows.count()).toBeGreaterThan(0);
  // Most owed first, every amount to the cent, and what each is for.
  const amounts = (await rows.locator('[data-slot="money"]').allInnerTexts()).map(parseCents);
  expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  const alex = rows.filter({ hasText: "Alex Chen" });
  await expect(alex).toContainText("Starting balance + Los Tacos No. 1");
  // Remind opens a Venmo request for exactly what Alex owes (Jordan has no Venmo username saved: no Remind).
  const remind = alex.getByRole("link", { name: /^Remind Alex Chen/ });
  const url = new URL((await remind.getAttribute("href")) ?? "");
  expect(url.searchParams.get("recipients")).toBe("alex-chen-example");
  // The same note as his card's request: never the names of his rows (Venmo notes can be public).
  expect(url.searchParams.get("note")).toBe("From Tab: what's still open");
  expect(parseCents(url.searchParams.get("amount") ?? "")).toBe(parseCents(await alex.locator('[data-slot="money"]').innerText()));
  await expect(rows.filter({ hasText: "Jordan" }).getByRole("link", { name: /^Remind/ })).toHaveCount(0);
  await expect(page.getByTestId("owed-oldest")).toHaveText(/^Oldest: .+, [A-Z][a-z]{2} \d{1,2} · (today|1 day ago|\d+ days ago)$/);
  const faces = owed.getByRole("link");
  await faces.filter({ hasText: "Alex Chen" }).click();
  await page.waitForURL(`/people/${december.people["alex"]}`);
  await expect(page.getByRole("heading", { level: 1, name: "Alex Chen" })).toBeVisible();
});

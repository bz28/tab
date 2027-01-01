import type { Page } from "@playwright/test";

import { draftsLanded, expect, isPhone, runDecember, screenshot, test } from "./december";
import { addRows } from "./seed-accounts";

/**
 * Finding anyone to split with (S2–S6): the people picker under "Who was this for?", the same one on the review
 * card and the Split sheet. Nine friends (December's three and six more, fake), so most aren't on the faces row.
 */
test.describe.configure({ timeout: 150_000 });

const card = (page: Page) => page.getByTestId("review-card");
const main = (page: Page) => page.getByTestId("main-action");
const search = (page: Page) => page.getByRole("searchbox", { name: "Find someone" });
const faces = (page: Page) => page.getByRole("list", { name: /^(People you split with most|Everyone)$/ });
const face = (page: Page, name: string) => faces(page).getByRole("checkbox", { name: new RegExp(`^${name}( \\(\\d\\))?$`) });
const results = (page: Page) => page.getByRole("list", { name: /^People matching/ });

/** A fresh December with nine friends, To review open on Los Tacos (Alex pre-ticked). */
async function openReview(page: Page, email: string) {
  await runDecember(email, "--split-history", "--more-people");
  await page.goto("/review");
  await page.waitForLoadState("networkidle");
  await expect(card(page)).toContainText("Los Tacos No. 1");
}

test("S2 S3 S4 find someone not on the faces by typing, See all, and add someone new from the search", async ({ page, workerEmail }, testInfo) => {
  await openReview(page, workerEmail);
  await screenshot(page, testInfo, "picker-card");
  // The four you split with most show, and Chloé (7th) doesn't, until you look for her.
  await expect(faces(page).getByRole("checkbox")).toHaveCount(4);
  await expect(face(page, "Chloé Martin")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "See all 9" })).toBeVisible();

  // S2: typed without the accent, from the middle of her name too.
  await search(page).fill("artin");
  await expect(results(page).getByRole("checkbox")).toHaveCount(1);
  await expect(results(page).getByRole("checkbox")).toHaveAccessibleName("Chloé Martin");
  await search(page).fill("chloe");
  await screenshot(page, testInfo, "picker-search");
  await results(page).getByRole("checkbox", { name: "Chloé Martin" }).click();
  await expect(search(page)).toHaveValue("");
  await expect(face(page, "Chloé Martin")).toHaveAttribute("aria-checked", "true");
  await expect(main(page)).toHaveText(/Split 3 ways · Next/);
  // Taken out again, her face stays where it is (nothing vanishes under your thumb).
  await face(page, "Chloé Martin").click();
  await expect(face(page, "Chloé Martin")).toHaveAttribute("aria-checked", "false");
  await expect(main(page)).toHaveText(/Split 2 ways · Next/);
  await face(page, "Chloé Martin").click();

  // S3: See all shows everyone, scrollable; tick Casey (the last), then Show fewer keeps the ticked.
  await page.getByRole("button", { name: "See all 9" }).click();
  await expect(faces(page).getByRole("checkbox")).toHaveCount(9);
  await face(page, "Casey Nguyen").click();
  await expect(main(page)).toHaveText(/Split 4 ways · Next/);
  await screenshot(page, testInfo, "picker-see-all");
  await page.getByRole("button", { name: "Show fewer" }).click();
  await expect(face(page, "Casey Nguyen")).toHaveAttribute("aria-checked", "true");
  await expect(face(page, "Taylor Brooks")).toHaveCount(0);

  // S4: nobody has the name, so the last option adds them; they're ticked as part of the draft.
  await search(page).fill("Dana Fox");
  await expect(results(page).getByRole("checkbox")).toHaveCount(0);
  await screenshot(page, testInfo, "picker-add-new");
  await results(page).getByRole("button", { name: "Add “Dana Fox” as a new person" }).click();
  await expect(face(page, "Dana Fox")).toHaveAttribute("aria-checked", "true");
  await expect(main(page)).toHaveText(/Split 5 ways · Next/);
  // A name you have already isn't offered as someone new.
  await search(page).fill("dana fox");
  await expect(results(page).getByRole("button", { name: /as a new person/ })).toHaveCount(0);
  await search(page).fill("");

  // Every tick is a draft: Next drafts the split, nothing counted yet; Back opens it as drafted.
  await main(page).click();
  await expect(card(page)).not.toContainText("Los Tacos No. 1");
  await draftsLanded(page);
  await page.getByRole("button", { name: /^Back/ }).first().click();
  await expect(card(page)).toContainText("Los Tacos No. 1");
  await expect(page.getByTestId("draft-note")).toBeVisible();
  for (const name of ["Alex Chen", "Chloé Martin", "Casey Nguyen", "Dana Fox"]) await expect(face(page, name)).toHaveAttribute("aria-checked", "true");
  await expect(main(page)).toHaveText(/Split 5 ways · Next/);
  if (isPhone(testInfo)) await screenshot(page, testInfo, "picker-drafted");
});

test("S5 on a laptop: / goes to the search, ↵ ticks the top match, 1–9 still tick the faces shown", async ({ page, workerEmail }, testInfo) => {
  test.skip(isPhone(testInfo), "keys are for the laptop");
  await openReview(page, workerEmail);
  await page.keyboard.press("/");
  await expect(search(page)).toBeFocused();
  // Typing in the search never answers the card: m, n and t are letters here.
  await page.keyboard.type("morgan");
  await expect(search(page)).toHaveValue("morgan");
  await page.keyboard.press("Enter");
  await expect(search(page)).toHaveValue("");
  await expect(face(page, "Morgan Diaz")).toHaveAttribute("aria-checked", "true");
  await expect(card(page), "↵ in the search ticks, it doesn't go to the next card").toContainText("Los Tacos No. 1");
  await expect(main(page)).toHaveText(/Split 3 ways · Next/);
  // ↵ on a name no one has adds them.
  await page.keyboard.type("Riley Ko");
  await page.keyboard.press("Enter");
  await expect(face(page, "Riley Ko")).toHaveAttribute("aria-checked", "true");
  // Out of the search, the number keys tick the faces in the order shown: 2 is Sam.
  await search(page).blur();
  await page.keyboard.press("2");
  await expect(face(page, "Sam Park")).toHaveAttribute("aria-checked", "true");
  await expect(main(page)).toHaveText(/Split 5 ways · Next/);
  await page.keyboard.press("Enter");
  await expect(card(page)).not.toContainText("Los Tacos No. 1");
});

test("S6 the Split sheet finds anyone with the same picker, and Save keeps its own rules", async ({ page, workerEmail }, testInfo) => {
  const { stdout } = await runDecember(workerEmail, "--more-people");
  const ids = JSON.parse(stdout) as { rows: Record<string, string> };
  await page.goto(`/activity/${ids.rows["whole-foods"]}/split`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Split" })).toBeVisible();
  await page.getByRole("radio", { name: "Even" }).click();
  await search(page).fill("priya");
  await results(page).getByRole("checkbox", { name: "Priya Shah" }).click();
  await expect(face(page, "Priya Shah")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("split-line").filter({ hasText: "Priya Shah" })).toBeVisible();
  await screenshot(page, testInfo, "picker-split-sheet");
  // Nothing saved until Save split.
  await page.getByRole("button", { name: "Save split" }).click();
  await page.getByRole("status").filter({ hasText: "Split saved" }).waitFor();
  await expect(page.getByTestId("split-line").filter({ hasText: "Priya Shah" })).toBeVisible();
});

test("W14 the faces are in one order on every screen that picks people: To review's card, Add's Who was this for?, and Who is this? on money in", async ({ page, workerEmail }) => {
  await openReview(page, workerEmail);
  const names = async () => (await faces(page).getByRole("checkbox").all()).map((f) => f.getAttribute("aria-label"));
  const onCard = await Promise.all(await names());
  // Add's sheet, a cash purchase: the same faces, in the same places.
  await page.goto("/activity");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /^Add/ }).first().click();
  await expect(faces(page)).toBeVisible();
  const onAdd = await Promise.all(await names());
  expect(onAdd.map((n) => n?.replace(/ \(\d\)$/, ""))).toEqual(onCard.map((n) => n?.replace(/ \(\d\)$/, "")));
  // Who is this?, with nothing typed: your people listed in that order (the first four of them are the faces).
  await page.keyboard.press("Escape");
  const [zelle] = await addRows(page, [{ account: "Chase Checking", amount: 6000, name: "Zelle from SAM P PARK", date: "2026-12-30" }]);
  await page.goto(`/review?row=${zelle}`);
  await page.waitForLoadState("networkidle");
  const listed = page.getByTestId("who-is-this").getByRole("list", { name: "Your people" }).getByRole("checkbox");
  const who = await Promise.all((await listed.all()).map((c) => c.locator("span.truncate").textContent()));
  expect(who.slice(0, onCard.length)).toEqual(onCard.map((n) => n?.replace(/ \(\d\)$/, "")));
  // The name as the card reads it, and a face for whoever sent it (never the row's "Z").
  await expect(page.getByTestId("who-is-this")).toContainText("Add “Sam P Park” as a new person");
  const head = page.getByTestId("review-card").getByRole("heading", { name: "Sam P Park paid you · Zelle" }).locator("xpath=../..");
  await expect(head.locator('[data-slot="avatar"]')).toHaveText("S");
  await expect(head.locator('[data-slot="merchant-tile"]')).toHaveCount(0);
});

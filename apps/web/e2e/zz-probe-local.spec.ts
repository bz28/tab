import { test } from "./december";
test("probe", async ({ page, december }) => {
  await page.goto(`/activity/${december.rows["venmo-alex-150"]}/link`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("purchase").filter({ hasText: "Los Tacos No. 1" }).getByRole("checkbox").click();
  await page.getByTestId("purchase").filter({ hasText: "Whole Foods" }).first().getByRole("checkbox").click();
  await page.getByLabel("Amount for Whole Foods").fill("109.45");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.waitForTimeout(4000);
  console.log("ALERTS", JSON.stringify(await page.getByRole("alert").allInnerTexts()), "STATUS", JSON.stringify(await page.getByRole("status").allInnerTexts()));
  for (const name of ["Via Carota", "Ticketmaster", "Lilia", "Bar Goto"]) console.log(name, JSON.stringify(await page.getByTestId("purchase").filter({ hasText: name }).allInnerTexts()));
  await page.screenshot({ path: "/tmp/tab-shots/probe.png" });
});

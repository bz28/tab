import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { peopleList } from "@/lib/labels/sheets";
import { december, TODAY } from "@/lib/server/labels/test-helpers";

import { homeView } from "./home";

/** H7: Home's Owed to you is the ledger's net, and the list under it adds up to it. Made-up December. */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const DEC = { kind: "month", from: "2026-12-01", to: "2026-12-31" } as const;

describe.skipIf(!serverUrl)("Home's owed to you", () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => (t = await createTestDatabase(serverUrl ?? "")));
  afterAll(async () => t?.drop());

  test("H7 someone you owe is listed under Owed to you (You owe Sam $10.00), so the list adds up to the number over it", async () => {
    const d = await december(t.db);
    // A $20.00 store refund with no charge picked, split with Sam: Sam's balance is −$10.00.
    const refund = await d.arrive({ amount: 2000, name: "Made-up Outfitters refund", bankCategory: "GENERAL_MERCHANDISE", date: "2026-12-20" });
    await d.ok({ kind: "splitEven", rowId: refund, people: [ME, d.person("sam")] });
    const tab = await d.view();
    const home = homeView(tab, DEC, TODAY);
    const sam = home.owing.find((p) => p.person === d.person("sam"));
    expect(sam?.owes).toBe(tab.owedToYou.byPerson[d.person("sam")]);
    expect(sam?.owes).toBeLessThan(0);
    expect(home.owing.reduce((sum, p) => sum + p.owes, 0)).toBe(home.owedToYou);
    // The same net number People shows, person by person.
    const people = peopleList(tab.state);
    expect(home.owedToYou).toBe(people.total);
    expect(home.owing.map((p) => [p.person, p.owes])).toEqual(people.people.filter((p) => p.owesYou !== 0).map((p) => [p.person, p.owesYou]));
  });
});

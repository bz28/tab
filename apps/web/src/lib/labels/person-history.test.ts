import { expect, test } from "vitest";

import { personSections, shareStatus } from "./person-history";
import type { PersonItem } from "./sheets";

// Fake rows and people only: Sam's shares and paybacks in the made-up December and November.
const row = (id: string, name: string) => ({ id, name, account: "Chase ··4821", amount: -10000, date: "2026-12-01" }) as unknown as Extract<PersonItem, { kind: "share" }>["row"];
const venmo = (id: string) => ({ id, name: "Sam Park", account: "Venmo", amount: 9000, date: "2026-12-20" }) as unknown as Extract<PersonItem, { kind: "link" }>["payment"];
const share = (id: string, date: string, amount: number, open: number): PersonItem => ({ kind: "share", key: `share:${id}`, date, row: row(id, id), amount, open });
const link = (payment: string, date: string, what: string, amount: number, i: number): PersonItem => ({
  kind: "link",
  key: `link:${i}`,
  date,
  payment: venmo(payment),
  what,
  amount,
  share: { rowId: what, person: "sam" },
  made: false,
});

test("N16 a person's page: Open first (what's still owed, and what came loose), then the settled history by month, one line per payment with its pieces", () => {
  // Newest first, as personSheet gives them.
  const items: PersonItem[] = [
    share("delta", "2026-12-26", 11706, 11706),
    link("venmo-1", "2026-12-20", "Lilia", 6000, 1),
    link("venmo-1", "2026-12-20", "Airbnb", 3000, 2),
    share("lilia", "2026-12-18", 6000, 0),
    share("airbnb", "2026-12-15", 8706, 5706),
    { kind: "loose", key: "loose:x", date: "2026-12-10", words: "Sam's $20.00 link came loose", amount: 2000 },
    share("dig", "2026-11-25", 4200, 0),
    { kind: "onMe", key: "onMe:3", date: "2026-11-21", what: "Joe's Pizza", rowId: "pizza", amount: 1500 },
  ];
  const { open, paidBack, paidBackCount } = personSections(items);
  expect(open.map((i) => i.key)).toEqual(["share:delta", "share:airbnb", "loose:x"]);
  expect(paidBack.map((g) => g.month)).toEqual(["2026-12", "2026-11"]);
  const december = paidBack[0]?.lines ?? [];
  // The Venmo is one line, $90.00 in all, with both pieces under it.
  expect(december.map((l) => l.key)).toEqual(["payment:venmo-1", "share:lilia"]);
  const payment = december[0];
  expect(payment?.kind === "payment" && payment.amount).toBe(9000);
  expect(payment?.kind === "payment" && payment.pieces.map((p) => p.kind === "link" && p.what)).toEqual(["Lilia", "Airbnb"]);
  expect(paidBack[1]?.lines.map((l) => l.key)).toEqual(["share:dig", "onMe:3"]);
  expect(paidBackCount).toBe(4);
});

test("N16 every share says where it stands: open in full, part open, or settled", () => {
  expect(shareStatus({ amount: 11706, open: 11706 })).toBe("$117.06 open");
  expect(shareStatus({ amount: 11706, open: 5706 })).toBe("$57.06 of $117.06 open");
  expect(shareStatus({ amount: 11706, open: 0 })).toBe("settled");
});

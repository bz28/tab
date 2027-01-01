import type { PlaidTransaction } from "@/lib/server/plaid/api";
import { FakeBank, plaidTxn } from "./fake-plaid";

/**
 * Two years of made-up history at the size of a real user's (about 3,150
 * rows on 6 accounts and 2 logins): a bank login with checking, savings and
 * three cards, and a Venmo login sent as Plaid sends it (depository /
 * checking). Monthly card payments, Venmo payments funded from the bank,
 * transfers from Venmo to the bank, Zelles and everyday spending. Every name,
 * amount and id is made up, and the same every run (a fixed seed, no
 * Math.random), so timings and query counts compare run to run.
 */

export const BIG = { checking: "big-checking", savings: "big-savings", cards: ["big-card-a", "big-card-b", "big-card-c"], venmo: "big-venmo" } as const;
const CARD_MASKS = ["4821", "8811", "5532"];

/** A small fixed-seed generator (mulberry32): the same history every run. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MERCHANTS: [string, string, string][] = [
  ["Whole Foods", "FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES"],
  ["Starbucks", "FOOD_AND_DRINK", "FOOD_AND_DRINK_COFFEE"],
  ["Uber", "TRANSPORTATION", "TRANSPORTATION_TAXIS_AND_RIDE_SHARES"],
  ["Shell", "TRANSPORTATION", "TRANSPORTATION_GAS"],
  ["AMC", "ENTERTAINMENT", "ENTERTAINMENT_TV_AND_MOVIES"],
  ["Levain Bakery", "FOOD_AND_DRINK", "FOOD_AND_DRINK_OTHER_FOOD_AND_DRINK"],
  ["Via Carota", "FOOD_AND_DRINK", "FOOD_AND_DRINK_RESTAURANT"],
  ["Duane Reade", "GENERAL_MERCHANDISE", "GENERAL_MERCHANDISE_PHARMACIES"],
  ["Spotify", "ENTERTAINMENT", "ENTERTAINMENT_MUSIC_AND_AUDIO"],
  ["Con Edison", "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY"],
];
const FRIENDS = ["Alex Chen", "Sam Park", "Jordan Lee"];

const day = (start: string, offset: number) => {
  const d = new Date(`${start}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

/** The bank login's and Venmo login's rows, and how many same-money pairs the rules should find across them. */
export function bigHistory(days = 730, start = "2025-01-01") {
  const rand = seeded(20261230);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)] as T;
  const dollars = (lo: number, hi: number) => Math.round((lo + rand() * (hi - lo)) * 100) / 100;
  const bank: PlaidTransaction[] = [];
  const venmo: PlaidTransaction[] = [];
  let n = 0;
  const id = (p: string) => `${p}-${(n++).toString().padStart(5, "0")}`;
  let venmoPairs = 0;
  let cardPairs = 0;
  let ownPairs = 0;

  for (let i = 0; i < days; i++) {
    const date = day(start, i);
    // Everyday spending on the cards and from checking.
    const onCards = 1 + Math.floor(rand() * 2.6);
    for (let k = 0; k < onCards; k++) {
      const [name, category, detailed] = pick(MERCHANTS);
      bank.push(plaidTxn({ id: id("b"), account: pick(BIG.cards), amount: dollars(3, 140), name, date, category, detailed }));
    }
    if (rand() < 0.9) {
      const [name, category, detailed] = pick(MERCHANTS);
      bank.push(plaidTxn({ id: id("b"), account: BIG.checking, amount: dollars(5, 220), name, date, category, detailed }));
    }
    // A Zelle to or from a friend now and then.
    if (rand() < 0.08) {
      const out = rand() < 0.6;
      bank.push(plaidTxn({ id: id("b"), account: BIG.checking, amount: out ? dollars(10, 300) : -dollars(10, 300), name: `Zelle payment ${out ? "to" : "from"} ${pick(FRIENDS).toUpperCase()}`, date, category: out ? "TRANSFER_OUT" : "TRANSFER_IN" }));
    }
    // Venmo: paid from the bank (both sides money out), from the balance, money in from friends.
    if (rand() < 0.62) {
      const amount = dollars(8, 180);
      const friend = pick(FRIENDS);
      const r = rand();
      if (r < 0.4) {
        venmo.push(plaidTxn({ id: id("v"), account: BIG.venmo, amount, name: friend, date, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
        bank.push(plaidTxn({ id: id("b"), account: BIG.checking, amount, name: "Venmo", date: day(date, 1), category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
        venmoPairs++;
      } else if (r < 0.75) {
        venmo.push(plaidTxn({ id: id("v"), account: BIG.venmo, amount, name: friend, date, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
      } else {
        venmo.push(plaidTxn({ id: id("v"), account: BIG.venmo, amount: -amount, name: friend, date, category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
      }
    }
    // Every other week, Venmo's balance goes to the bank.
    if (i % 14 === 6) {
      const amount = dollars(40, 400);
      venmo.push(plaidTxn({ id: id("v"), account: BIG.venmo, amount, name: "Standard transfer", date, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
      bank.push(plaidTxn({ id: id("b"), account: BIG.checking, amount: -amount, name: "Venmo", date: day(date, 1), category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
      venmoPairs++;
    }
    // Paychecks, rent, and a move to savings, twice a month.
    if (i % 15 === 0) {
      bank.push(plaidTxn({ id: id("b"), account: BIG.checking, amount: -dollars(2400, 2600), name: "ACME PAYROLL", date, category: "INCOME", detailed: "INCOME_WAGES" }));
      bank.push(plaidTxn({ id: id("b"), account: BIG.savings, amount: -dollars(0.5, 3), name: "Interest", date, category: "INCOME", detailed: "INCOME_INTEREST_EARNED" }));
      bank.push(plaidTxn({ id: id("b"), account: BIG.savings, amount: -200, name: "Online Transfer from CHK ...0193", date, category: "TRANSFER_IN", detailed: "TRANSFER_IN_SAVINGS" }));
      bank.push(plaidTxn({ id: id("b"), account: BIG.checking, amount: 200, name: "Online Transfer to SAV ...2201", date, category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_SAVINGS" }));
      ownPairs++;
    }
    // Each card's monthly payment out of checking.
    for (const [c, card] of BIG.cards.entries()) {
      if (i % 30 !== 10 + c * 5) continue;
      const amount = dollars(300, 1800);
      bank.push(plaidTxn({ id: id("b"), account: BIG.checking, amount, name: `Payment to Chase card ending in ${CARD_MASKS[c]} ${date.slice(5)}`, date, category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
      bank.push(plaidTxn({ id: id("b"), account: card, amount: -amount, name: "Payment Thank You-Mobile", date, category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
      cardPairs++;
    }
  }
  return { bank, venmo, venmoPairs, cardPairs, ownPairs };
}

/** The two logins as fake Plaid banks, with `days` of history: the bank's five accounts, and Venmo's one, as Plaid sends Venmo. */
export function bigBanks(days = 730, start = "2025-01-01") {
  const history = bigHistory(days, start);
  const bank = new FakeBank()
    .account(BIG.checking, "TOTAL CHECKING", "0193")
    .account(BIG.savings, "SAVINGS", "2201", "depository", "savings")
    .account(BIG.cards[0], "SAPPHIRE", CARD_MASKS[0] ?? null, "credit", "credit card")
    .account(BIG.cards[1], "FREEDOM", CARD_MASKS[1] ?? null, "credit", "credit card")
    .account(BIG.cards[2], "FREEDOM UNLIMITED", CARD_MASKS[2] ?? null, "credit", "credit card")
    .add(...history.bank);
  bank.pageSize = 500;
  const venmo = new FakeBank().account(BIG.venmo, "Venmo", "4442", "depository", "checking").add(...history.venmo);
  venmo.pageSize = 500;
  venmo.accessToken = "access-sandbox-fake-venmo-0000-0000-0000-000000000000";
  venmo.plaidItemId = "fake-item-venmo";
  return { bank, venmo, history };
}

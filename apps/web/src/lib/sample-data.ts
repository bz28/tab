/**
 * A small slice of the made-up December, typed, for screens built before the
 * real data arrives. Fake data only. This is swapped for packages/fixtures
 * once that package merges (PR 3), and for the database after that.
 */
export type AccountKind = "checking" | "card" | "venmo";

export type SampleAccount = {
  id: string;
  name: string;
  /** Last four digits only, as Plaid gives them. Never a full account number. */
  mask: string | null;
  kind: AccountKind;
  /** "reconnect": the bank asked for a fresh sign-in; nothing is lost meanwhile. */
  status: "connected" | "reconnect";
  /** When the last sync finished, ISO 8601. */
  lastSyncedAt: string;
};

export const sampleAccounts: readonly SampleAccount[] = [
  {
    id: "acct_chase_checking",
    name: "Chase Checking",
    mask: "0193",
    kind: "checking",
    status: "connected",
    lastSyncedAt: "2026-12-28T22:52:00-05:00",
  },
  {
    id: "acct_chase_sapphire",
    name: "Chase Sapphire",
    mask: "4821",
    kind: "card",
    status: "connected",
    lastSyncedAt: "2026-12-28T22:52:00-05:00",
  },
  {
    id: "acct_venmo",
    name: "Venmo",
    mask: null,
    kind: "venmo",
    status: "reconnect",
    lastSyncedAt: "2026-12-26T09:14:00-05:00",
  },
];

export type SamplePerson = { id: string; name: string };

export const samplePeople: readonly SamplePerson[] = [
  { id: "person_alex", name: "Alex" },
  { id: "person_sam", name: "Sam" },
  { id: "person_jordan", name: "Jordan" },
];

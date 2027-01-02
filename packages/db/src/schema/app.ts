import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

/**
 * Tab's data. Every table here has user_id, and row-level security (in the
 * 0001 migration) lets the app role see only rows whose user_id is the
 * signed-in user. Each table also has a unique (user_id, id), and child rows
 * point at their parents with (user_id, parent_id), so a row can never
 * reference another user's row even though foreign-key checks skip RLS.
 * Every unique key besides the primary key starts with user_id too, so one
 * user's provider ids can never collide with (and so reveal) another user's.
 * Primary keys are random uuids made by the database: write paths never take
 * an id from the browser.
 *
 * Money is integer cents (bigint), money out is negative, with a currency
 * column. Totals and balances are computed in packages/ledger, never stored.
 */

const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const cents = (name: string) => bigint(name, { mode: "number" }).notNull();
const currency = () => text("currency").notNull();
const currencyCheck = (table: string, column: AnyPgColumn) => check(`${table}_currency_iso`, sql`${column} ~ '^[A-Z]{3}$'`);

export const rowType = pgEnum("row_type", ["spending", "income", "transfer", "payback", "refund"]);
export const actor = pgEnum("actor", ["user", "rule", "sync"]);
export const pairedBy = pgEnum("paired_by", ["rule", "user"]);
/** How far Plaid's first pull of a login's history has got: nothing yet, the last few weeks, or all of it. */
export const historyStatus = pgEnum("history_status", ["pulling", "recent", "complete"]);

/**
 * One Plaid connection (a bank login). The access token is AES-GCM encrypted
 * (src/crypto.ts) and the app role can't select it. Disconnecting revokes it at
 * Plaid and clears it here; the item stays (with its history) until you delete it.
 */
export const plaidItems = pgTable(
  "plaid_items",
  {
    id: id(),
    userId: userId(),
    plaidItemId: text("plaid_item_id").notNull(),
    institutionId: text("institution_id"),
    institutionName: text("institution_name"),
    /** None once disconnected. */
    accessTokenEncrypted: text("access_token_encrypted"),
    syncCursor: text("sync_cursor"),
    /** The day you connected: rows before your first connection's day are "before Tab". */
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    /** When you last asked for Sync now (or Retry): one ask per login a minute, claimed atomically. */
    syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
    /** Plaid's first pull of this login's history: "pulling" until its first rows are ready, "recent" with the last weeks in, "complete" once it all is. */
    historyStatus: historyStatus("history_status").notNull().default("pulling"),
    /**
     * What's wrong with this login, as the code the last sync stopped on: Plaid's error code (ITEM_LOGIN_REQUIRED,
     * INTERNAL_SERVER_ERROR…) or Tab's own (TOKEN_UNREADABLE, UNKNOWN). None once a sync works. Never a message or a token.
     * What it means for you (try again later, sign in again, or disconnect) is worked out from it in one place:
     * apps/web/src/lib/plaid/login-state.ts.
     */
    syncError: text("sync_error"),
    /** When that sync failed (the latest try). Set exactly when sync_error is. */
    syncErrorAt: timestamp("sync_error_at", { withTimezone: true }),
    /** A sync of this login started then and hasn't ended (cleared when it does; one older than a few minutes died and is ignored). */
    syncingSince: timestamp("syncing_since", { withTimezone: true }),
    /** Set when you disconnect: Plaid's access is revoked and the token is gone. */
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("plaid_items_user_id_id").on(t.userId, t.id),
    unique("plaid_items_user_plaid_item").on(t.userId, t.plaidItemId),
    check("plaid_items_token_until_disconnected", sql`(${t.accessTokenEncrypted} is null) = (${t.disconnectedAt} is not null)`),
    check("plaid_items_sync_error_has_time", sql`(${t.syncError} is null) = (${t.syncErrorAt} is null)`),
  ],
);

/**
 * A revoke at Plaid still owed: you disconnected a login (or Tab refused a
 * second connection of one) while Plaid couldn't be reached, so its access
 * token waits here, encrypted, until the daily sync's retry gives it up at
 * Plaid (apps/web/src/lib/server/plaid/items.ts, retryRevokes). Owner only:
 * the app role has no grant on it at all. Not tied to the login's row, so
 * deleting that login's history (or the user) doesn't lose the revoke.
 */
export const plaidRevokesOwed = pgTable("plaid_revokes_owed", {
  id: id(),
  /** Tab's id for the login, for the log line only (the login itself may be gone); none for a second connection Tab refused (F2). */
  itemId: uuid("item_id"),
  accessTokenEncrypted: text("access_token_encrypted").notNull(),
  /** The code the last try stopped on. */
  lastError: text("last_error").notNull(),
  lastTriedAt: timestamp("last_tried_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
});

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    userId: userId(),
    plaidItemId: uuid("plaid_item_id").notNull(),
    plaidAccountId: text("plaid_account_id").notNull(),
    name: text("name").notNull(),
    officialName: text("official_name"),
    /** Last 4 digits only, as Plaid sends them. Never a full account number. */
    mask: text("mask"),
    type: text("type").notNull(),
    subtype: text("subtype"),
    currency: currency(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("accounts_user_id_id").on(t.userId, t.id),
    unique("accounts_user_plaid_account").on(t.userId, t.plaidAccountId),
    foreignKey({ columns: [t.userId, t.plaidItemId], foreignColumns: [plaidItems.userId, plaidItems.id] }).onDelete("cascade"),
    check("accounts_mask_last4", sql`${t.mask} is null or ${t.mask} ~ '^[0-9]{0,4}$'`),
    currencyCheck("accounts", t.currency),
  ],
);

/**
 * A Row, exactly as the bank or Venmo sent it (rule 1). Rows are versioned and
 * append-only: when the provider modifies a row, the new data is a new row
 * (same provider id, the next version) and the old one is marked superseded,
 * pointing at it. A trigger refuses every other update; the only changes
 * allowed are setting `removed` and, once, `superseded_by_id`. The app role
 * can't delete rows.
 *
 * A row you added yourself (provider "manual", on no account) is a row too,
 * versioned the same way: an edit is its next version and Delete marks it
 * removed, both through the write path with history (an `addedRow` slot), and
 * Undo moves which version is current back. What you entered is never edited.
 */
export const transactions = pgTable(
  "transactions",
  {
    id: id(),
    userId: userId(),
    /** The account it's on. None exactly when it's a row you added yourself (provider "manual"): it's on no account. */
    accountId: uuid("account_id"),
    /** Who sent it: "plaid", or "manual" for a row you added (its `raw` is what you entered: name, amount, date, how you paid). */
    provider: text("provider").notNull(),
    providerTransactionId: text("provider_transaction_id").notNull(),
    /** Integer cents; money out is negative. None only when the row needs attention (the provider's amount isn't whole cents). */
    amountCents: bigint("amount_cents", { mode: "number" }),
    currency: currency(),
    authorizedDate: date("authorized_date", { mode: "string" }),
    postedDate: date("posted_date", { mode: "string" }),
    pending: boolean("pending").notNull(),
    /** For a posted row, the pending row it replaced (the provider's id). */
    pendingTransactionId: text("pending_transaction_id"),
    merchant: text("merchant"),
    counterparty: text("counterparty"),
    /** The provider's own category words for the row (Plaid's), as sent. Mapped to yours through bank_category_mappings. */
    bankCategory: text("bank_category"),
    /** The other account the provider names on the row, in its words (a Venmo "paid from Chase ··0193", "Venmo balance"), as sent. Transfer pairing reads it. */
    namedAccount: text("named_account"),
    /** When the purchase was made, when the provider gives a time (it dates the row in your time zone). */
    authorizedAt: timestamp("authorized_at", { withTimezone: true, mode: "string" }),
    /** The provider's JSON, untouched. Never sent to the browser. */
    raw: jsonb("raw").notNull(),
    /** 1 for the row as first sent; each provider modification adds the next version. */
    version: integer("version").notNull().default(1),
    /** Set once, when a newer version of this row arrives. Current rows have none. */
    supersededById: uuid("superseded_by_id"),
    removed: boolean("removed").notNull().default(false),
    /**
     * When the sync marked a bank row removed (the bank dropped it): set once, with `removed`, never again. How long a
     * pair you made on a pending row the bank dropped has waited for its posted row reads it (D15). Rows you added
     * have none (Delete and Undo move `removed` both ways).
     */
    removedAt: timestamp("removed_at", { withTimezone: true, mode: "string" }),
    /**
     * Why Tab couldn't read this row (e.g. an amount that isn't whole cents). It's kept, as sent,
     * out of every total, and the Accounts screen names it. Never rounded, never guessed.
     */
    needsAttention: text("needs_attention"),
    createdAt: createdAt(),
  },
  (t) => [
    check("transactions_amount_or_attention", sql`(${t.amountCents} is null) = (${t.needsAttention} is not null)`),
    unique("transactions_user_id_id").on(t.userId, t.id),
    unique("transactions_user_provider_id_version").on(t.userId, t.provider, t.providerTransactionId, t.version),
    foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }),
    foreignKey({ columns: [t.userId, t.supersededById], foreignColumns: [t.userId, t.id] }),
    check("transactions_version_positive", sql`${t.version} >= 1`),
    // A row you added is on no account and never pending; every row from a provider is on one of your accounts.
    check("transactions_manual_has_no_account", sql`(${t.provider} = 'manual') = (${t.accountId} is null)`),
    // ...and has one current version at a time by `removed` alone: an edit removes the old version, Undo brings it back.
    check("transactions_manual_never_pending_or_superseded", sql`${t.provider} <> 'manual' or (not ${t.pending} and ${t.supersededById} is null)`),
    index("transactions_user_authorized_idx").on(t.userId, t.authorizedDate),
    currencyCheck("transactions", t.currency),
  ],
);

export const categories = pgTable(
  "categories",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    parentId: uuid("parent_id"),
    color: text("color"),
    archived: boolean("archived").notNull().default(false),
    /** Merged into another category: its rows moved there, and it's gone from every list. */
    mergedIntoId: uuid("merged_into_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("categories_user_id_id").on(t.userId, t.id),
    foreignKey({ columns: [t.userId, t.parentId], foreignColumns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.mergedIntoId], foreignColumns: [t.userId, t.id] }),
    check("categories_not_own_parent", sql`${t.parentId} is null or ${t.parentId} <> ${t.id}`),
  ],
);

/** Which of your categories a bank category (Plaid's) lands in. No category: Tab has seen it, and you haven't mapped it. */
export const bankCategoryMappings = pgTable(
  "bank_category_mappings",
  {
    id: id(),
    userId: userId(),
    bankCategory: text("bank_category").notNull(),
    categoryId: uuid("category_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("bank_category_mappings_user_bank").on(t.userId, t.bankCategory),
    foreignKey({ columns: [t.userId, t.categoryId], foreignColumns: [categories.userId, categories.id] }),
  ],
);

/**
 * Labels sit on top of a row (rule 2): one per row. Changed only through the
 * write path (apps/web/src/lib/server/labels), which writes label_events.
 * No type means you never labeled the row: it counts "as is" (just you, the
 * bank's category), and the row here holds only its review mark, note or
 * what came loose from it.
 */
export const labels = pgTable(
  "labels",
  {
    id: id(),
    userId: userId(),
    transactionId: uuid("transaction_id").notNull(),
    type: rowType("type"),
    categoryId: uuid("category_id"),
    /** even: shares re-split when the row or its people change; custom: shares keep their proportions. */
    splitMode: text("split_mode"),
    /** For a Refund: the Spending row it refunds. */
    refundOfTransactionId: uuid("refund_of_transaction_id"),
    /** For a Payback: its "$X left" counts as Income. */
    restIsIncome: boolean("rest_is_income").notNull().default(false),
    /** Tab changed the shares on its own (a tip on a custom split); you should confirm. */
    toConfirm: boolean("to_confirm").notNull().default(false),
    reviewed: boolean("reviewed").notNull().default(false),
    note: text("note"),
    /** What came loose from this row (a link, a refund) and waits for you, so screens can flag it. */
    loose: jsonb("loose"),
    /** Rows you said aren't the same money as this one (you unpaired them, or picked "neither"): Tab never pairs them on its own. */
    apart: jsonb("apart"),
    /** On a pair's hidden row: the two amounts you said are still the same money (Keep paired), as { hidden, counted } in cents. */
    pairKept: jsonb("pair_kept"),
    /** On a row a pair made a Transfer: its labels before the pair (null: none) and the ones the pair wrote, so unpairing puts the first back. */
    pairedOver: jsonb("paired_over"),
    /**
     * On a row you never labeled (no type): a remap, an archive or a merge moved the bank's map since it arrived, so it
     * stays in the category it landed in (`landed_category_id`, none: No category). Not a label: its type is still the
     * one the bank's words give it.
     */
    landedKept: boolean("landed_kept").notNull().default(false),
    landedCategoryId: uuid("landed_category_id"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("labels_transaction").on(t.userId, t.transactionId),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.categoryId], foreignColumns: [categories.userId, categories.id] }),
    foreignKey({ columns: [t.userId, t.refundOfTransactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.landedCategoryId], foreignColumns: [categories.userId, categories.id] }),
    check("labels_landed_kept", sql`${t.landedKept} or ${t.landedCategoryId} is null`),
    check("labels_split_mode", sql`${t.splitMode} is null or ${t.splitMode} in ('even', 'custom')`),
    check("labels_typed_has_mode", sql`(${t.type} is null) = (${t.splitMode} is null)`),
  ],
);

export const people = pgTable(
  "people",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    venmoHandle: text("venmo_handle"),
    phone: text("phone"),
    email: text("email"),
    createdAt: createdAt(),
  },
  (t) => [unique("people_user_id_id").on(t.userId, t.id)],
);

/**
 * A name someone goes by as a payment's sender, other than their own ("Sam P" on Venmo is Sam Park), remembered
 * when you said who sent a payment from it. One person per name: `name_key` is the name as Tab compares it (case and
 * extra spaces aside), unique per user. Written only by the write path (a slot, with history).
 */
export const personNames = pgTable(
  "person_names",
  {
    id: id(),
    userId: userId(),
    personId: uuid("person_id").notNull(),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("person_names_user_id_name_key").on(t.userId, t.nameKey),
    foreignKey({ columns: [t.userId, t.personId], foreignColumns: [people.userId, people.id] }),
  ],
);

/** What a person owed you (positive) or you owed them (negative) before Tab. */
export const startingBalances = pgTable(
  "starting_balances",
  {
    id: id(),
    userId: userId(),
    personId: uuid("person_id").notNull(),
    amountCents: cents("amount_cents"),
    currency: currency(),
    asOf: date("as_of", { mode: "string" }).notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("starting_balances_user_id_id").on(t.userId, t.id),
    foreignKey({ columns: [t.userId, t.personId], foreignColumns: [people.userId, people.id] }),
    currencyCheck("starting_balances", t.currency),
  ],
);

/** One person's part of a row. person_id null means the share is yours. Shares summing to the row is the write path's job (rule 4). */
export const shares = pgTable(
  "shares",
  {
    id: id(),
    userId: userId(),
    transactionId: uuid("transaction_id").notNull(),
    personId: uuid("person_id"),
    amountCents: cents("amount_cents"),
    /** The share's place in its row's split: leftover cents go to the first, and screens list them in this order. */
    position: integer("position").notNull().default(0),
    /**
     * The payment whose "What did they pay you back for?" made this share (they weren't on the row before it),
     * recorded so unlinking it can ask whether they were in it at all. Null for every other share.
     */
    madeByTransactionId: uuid("made_by_transaction_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("shares_user_id_id").on(t.userId, t.id),
    unique("shares_transaction_person").on(t.userId, t.transactionId, t.personId).nullsNotDistinct(),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.madeByTransactionId], foreignColumns: [transactions.userId, transactions.id] }),
    check("shares_made_by_someone_else", sql`${t.madeByTransactionId} is null or ${t.personId} is not null`),
    foreignKey({ columns: [t.userId, t.personId], foreignColumns: [people.userId, people.id] }),
  ],
);

/**
 * Money that came in, attached to what it pays back: a share, or a starting
 * balance (exactly one). incoming_transaction_id null means "paid in cash"
 * (nothing to link). One link per payment and share, one cash mark per share.
 * Links from one payment never exceeding it is the write path's job (rule 4).
 */
/**
 * A payment another way: someone paid you back off your accounts (cash, a Zelle Tab doesn't see, anything else).
 * What it covers is its cash links (links.cash_payment_id), one per share; its amount is theirs added up, never stored.
 */
export const cashPayments = pgTable(
  "cash_payments",
  {
    id: id(),
    userId: userId(),
    personId: uuid("person_id").notNull(),
    /** The day they paid you, as you said it. */
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    /** How: "Cash", "Zelle", "Other", or your own words. */
    how: text("how").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("cash_payments_user_id_id").on(t.userId, t.id),
    foreignKey({ columns: [t.userId, t.personId], foreignColumns: [people.userId, people.id] }),
  ],
);

/**
 * A payee rule: every payment with one payee (on one account, when `account_id` is set) gets a type and/or a category,
 * unless you changed that payment yourself. Applied when rows are read (packages/ledger, `effectiveLabels`): nothing
 * is written on the rows. Changed only through the write path, as one slot with history and Undo.
 * The payee is exact: a merchant by its name, or a person a Zelle or Venmo is with, how and which way. `payee_key` is
 * the name as Tab compares it (case and extra spaces aside); one rule per payee per account (or any account).
 */
export const payeeRules = pgTable(
  "payee_rules",
  {
    id: id(),
    userId: userId(),
    payeeName: text("payee_name").notNull(),
    payeeKey: text("payee_key").notNull(),
    /** "Zelle" or "Venmo" for a person; none for a merchant. */
    payeeVia: text("payee_via"),
    /** "to" or "from" for a person; none for a merchant. */
    payeeDirection: text("payee_direction"),
    /** The one account it's for; none: any account. Its rules go with the account. */
    accountId: uuid("account_id"),
    /** The type it sets; none: it leaves the type. Never a refund. */
    type: rowType("type"),
    /** It sets a category (`category_id`, none: No category). */
    setsCategory: boolean("sets_category").notNull().default(false),
    categoryId: uuid("category_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("payee_rules_user_id_id").on(t.userId, t.id),
    unique("payee_rules_one_per_payee").on(t.userId, t.payeeVia, t.payeeDirection, t.payeeKey, t.accountId).nullsNotDistinct(),
    foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }).onDelete("cascade"),
    foreignKey({ columns: [t.userId, t.categoryId], foreignColumns: [categories.userId, categories.id] }),
    check("payee_rules_sets_something", sql`${t.type} is not null or ${t.setsCategory}`),
    check("payee_rules_no_refund", sql`${t.type} is null or ${t.type} <> 'refund'`),
    check("payee_rules_category_only_when_set", sql`${t.setsCategory} or ${t.categoryId} is null`),
    check("payee_rules_person", sql`(${t.payeeVia} is null) = (${t.payeeDirection} is null) and (${t.payeeVia} is null or ${t.payeeVia} in ('Zelle', 'Venmo')) and (${t.payeeDirection} is null or ${t.payeeDirection} in ('to', 'from'))`),
  ],
);

export const links = pgTable(
  "links",
  {
    id: id(),
    userId: userId(),
    incomingTransactionId: uuid("incoming_transaction_id"),
    shareId: uuid("share_id"),
    startingBalanceId: uuid("starting_balance_id"),
    /** On a cash link: the payment another way it's a piece of (none: a share marked paid in cash on its own). */
    cashPaymentId: uuid("cash_payment_id"),
    amountCents: cents("amount_cents"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.incomingTransactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.cashPaymentId], foreignColumns: [cashPayments.userId, cashPayments.id] }),
    check("links_cash_payment_is_cash", sql`${t.cashPaymentId} is null or ${t.incomingTransactionId} is null`),
    foreignKey({ columns: [t.userId, t.shareId], foreignColumns: [shares.userId, shares.id] }),
    foreignKey({ columns: [t.userId, t.startingBalanceId], foreignColumns: [startingBalances.userId, startingBalances.id] }),
    unique("links_one_per_payment_and_share").on(t.userId, t.incomingTransactionId, t.cashPaymentId, t.shareId, t.startingBalanceId).nullsNotDistinct(),
    check("links_amount_positive", sql`${t.amountCents} > 0`),
    check("links_one_target", sql`(${t.shareId} is null) <> (${t.startingBalanceId} is null)`),
    index("links_share_idx").on(t.shareId),
    index("links_incoming_idx").on(t.incomingTransactionId),
  ],
);

/** "On me": you decided (part of) this share isn't owed; it becomes your spend. */
export const onMeMarks = pgTable(
  "on_me_marks",
  {
    id: id(),
    userId: userId(),
    shareId: uuid("share_id").notNull(),
    amountCents: cents("amount_cents"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("on_me_marks_share").on(t.userId, t.shareId),
    foreignKey({ columns: [t.userId, t.shareId], foreignColumns: [shares.userId, shares.id] }),
    check("on_me_marks_amount_positive", sql`${t.amountCents} > 0`),
  ],
);

/** The same money in two places (rule 5): the counted row stays, the hidden one is a Transfer. */
export const transferPairs = pgTable(
  "transfer_pairs",
  {
    id: id(),
    userId: userId(),
    countedTransactionId: uuid("counted_transaction_id").notNull(),
    hiddenTransactionId: uuid("hidden_transaction_id").notNull(),
    pairedBy: pairedBy("paired_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("transfer_pairs_counted").on(t.userId, t.countedTransactionId),
    unique("transfer_pairs_hidden").on(t.userId, t.hiddenTransactionId),
    foreignKey({ columns: [t.userId, t.countedTransactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.hiddenTransactionId], foreignColumns: [transactions.userId, transactions.id] }),
    check("transfer_pairs_two_rows", sql`${t.countedTransactionId} <> ${t.hiddenTransactionId}`),
  ],
);

/**
 * History (rule 2): every change, append-only. The app role can insert and
 * read, never update or delete. One event per change: `before` and `after`
 * hold every piece of state it touched (the write path's slots), exactly, so
 * undo can put them back; the words are what the screen shows.
 */
export const labelEvents = pgTable(
  "label_events",
  {
    id: id(),
    userId: userId(),
    actor: actor("actor").notNull(),
    /** What kind of change it was (the write path's change kind: split, link, renameCategory…). */
    entity: text("entity").notNull(),
    /** The main thing it changed: a row, a category, a person or a starting balance. */
    entityId: uuid("entity_id").notNull(),
    /** The row the change was about, when there is one. */
    transactionId: uuid("transaction_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    /** What changed, in words ("Split", "Category"), and before and after as they read at the time. */
    what: text("what").notNull().default(""),
    beforeWords: text("before_words").notNull().default(""),
    afterWords: text("after_words").notNull().default(""),
    /** On an undo: what putting the change back let go of, in words ("Sam Park's $22.50 link came loose"), kept apart
     * from the change's own words so neither is ever read back out of the other. */
    letGoWords: text("let_go_words").notNull().default(""),
    /** This entry undid a change (shown "Undid: …"); a redo, the undo of an undo, is false. Kept apart from `what`,
     * which holds the change's own words (a category's name among them) and is never read back. */
    undid: boolean("undid").notNull().default(false),
    /** Set on an undo: the event it put back. */
    undoesId: uuid("undoes_id"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("label_events_user_id_id").on(t.userId, t.id),
    foreignKey({ columns: [t.userId, t.undoesId], foreignColumns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }),
    index("label_events_user_created_idx").on(t.userId, t.createdAt),
    index("label_events_entity_idx").on(t.entityId),
  ],
);

/**
 * A To review card's answer that isn't confirmed yet: what Confirm will send
 * through the write path for this row (`draft`: the changes, integer cents),
 * as the row and its labels were when you drafted it (`row_version`, a
 * fingerprint, and the amount then). Drafts are never labels: nothing that
 * counts (totals, balances, People, history) reads them; only To review does.
 * One per row. When the bank replaces the row (a pending charge posts, a new
 * version), the draft moves with the labels, and a fingerprint that no longer
 * matches asks you to look again: a draft is never adjusted on its own.
 */
export const reviewDrafts = pgTable(
  "review_drafts",
  {
    userId: userId(),
    transactionId: uuid("transaction_id").notNull(),
    rowVersion: text("row_version").notNull(),
    /** The row's amount when you drafted it (integer cents), to say what changed. */
    draftedAmountCents: cents("drafted_amount_cents"),
    draft: jsonb("draft").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "review_drafts_pkey", columns: [t.userId, t.transactionId] }),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }),
  ],
);

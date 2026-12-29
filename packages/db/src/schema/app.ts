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
export const plaidItemStatus = pgEnum("plaid_item_status", ["ok", "login_required"]);
export const pairedBy = pgEnum("paired_by", ["rule", "user"]);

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
    status: plaidItemStatus("status").notNull().default("ok"),
    /** The day you connected: rows before your first connection's day are "before Tab". */
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    /** Set when you disconnect: Plaid's access is revoked and the token is gone. */
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("plaid_items_user_id_id").on(t.userId, t.id),
    unique("plaid_items_user_plaid_item").on(t.userId, t.plaidItemId),
    check("plaid_items_token_until_disconnected", sql`(${t.accessTokenEncrypted} is null) = (${t.disconnectedAt} is not null)`),
  ],
);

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
 */
export const transactions = pgTable(
  "transactions",
  {
    id: id(),
    userId: userId(),
    accountId: uuid("account_id").notNull(),
    provider: text("provider").notNull(),
    providerTransactionId: text("provider_transaction_id").notNull(),
    /** Integer cents; money out is negative. */
    amountCents: cents("amount_cents"),
    currency: currency(),
    authorizedDate: date("authorized_date", { mode: "string" }),
    postedDate: date("posted_date", { mode: "string" }),
    pending: boolean("pending").notNull(),
    /** For a posted row, the pending row it replaced (the provider's id). */
    pendingTransactionId: text("pending_transaction_id"),
    merchant: text("merchant"),
    counterparty: text("counterparty"),
    /** The provider's JSON, untouched. Never sent to the browser. */
    raw: jsonb("raw").notNull(),
    /** 1 for the row as first sent; each provider modification adds the next version. */
    version: integer("version").notNull().default(1),
    /** Set once, when a newer version of this row arrives. Current rows have none. */
    supersededById: uuid("superseded_by_id"),
    removed: boolean("removed").notNull().default(false),
    /** Dated before the day you connected: kept as the bank labeled it. */
    beforeTab: boolean("before_tab").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("transactions_user_id_id").on(t.userId, t.id),
    unique("transactions_user_provider_id_version").on(t.userId, t.provider, t.providerTransactionId, t.version),
    foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }),
    foreignKey({ columns: [t.userId, t.supersededById], foreignColumns: [t.userId, t.id] }),
    check("transactions_version_positive", sql`${t.version} >= 1`),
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
    createdAt: createdAt(),
  },
  (t) => [
    unique("categories_user_id_id").on(t.userId, t.id),
    foreignKey({ columns: [t.userId, t.parentId], foreignColumns: [t.userId, t.id] }),
    check("categories_not_own_parent", sql`${t.parentId} is null or ${t.parentId} <> ${t.id}`),
  ],
);

/** Which of your categories a bank category (Plaid's) lands in. */
export const bankCategoryMappings = pgTable(
  "bank_category_mappings",
  {
    id: id(),
    userId: userId(),
    bankCategory: text("bank_category").notNull(),
    categoryId: uuid("category_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("bank_category_mappings_user_bank").on(t.userId, t.bankCategory),
    foreignKey({ columns: [t.userId, t.categoryId], foreignColumns: [categories.userId, categories.id] }),
  ],
);

/** Labels sit on top of a row (rule 2): one per row. Changed only through the write path in PR 4, which writes label_events. */
export const labels = pgTable(
  "labels",
  {
    id: id(),
    userId: userId(),
    transactionId: uuid("transaction_id").notNull(),
    type: rowType("type").notNull(),
    categoryId: uuid("category_id"),
    reviewed: boolean("reviewed").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("labels_transaction").on(t.userId, t.transactionId),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.categoryId], foreignColumns: [categories.userId, categories.id] }),
  ],
);

export const people = pgTable(
  "people",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
    venmoHandle: text("venmo_handle"),
    phone: text("phone"),
    email: text("email"),
    createdAt: createdAt(),
  },
  (t) => [unique("people_user_id_id").on(t.userId, t.id)],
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
    createdAt: createdAt(),
  },
  (t) => [
    unique("shares_user_id_id").on(t.userId, t.id),
    unique("shares_transaction_person").on(t.userId, t.transactionId, t.personId).nullsNotDistinct(),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.personId], foreignColumns: [people.userId, people.id] }),
  ],
);

/**
 * Money that came in, attached to a share it pays back. incoming_transaction_id
 * null means "paid in cash" (nothing to link). Links from one payment never
 * exceeding it is the write path's job (rule 4).
 */
export const links = pgTable(
  "links",
  {
    id: id(),
    userId: userId(),
    incomingTransactionId: uuid("incoming_transaction_id"),
    shareId: uuid("share_id").notNull(),
    amountCents: cents("amount_cents"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.incomingTransactionId], foreignColumns: [transactions.userId, transactions.id] }),
    foreignKey({ columns: [t.userId, t.shareId], foreignColumns: [shares.userId, shares.id] }),
    check("links_amount_positive", sql`${t.amountCents} > 0`),
    index("links_share_idx").on(t.shareId),
    index("links_incoming_idx").on(t.incomingTransactionId),
  ],
);

/** "On me": you decided this share isn't owed; it becomes your spend. */
export const onMeMarks = pgTable(
  "on_me_marks",
  {
    id: id(),
    userId: userId(),
    shareId: uuid("share_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("on_me_marks_share").on(t.userId, t.shareId),
    foreignKey({ columns: [t.userId, t.shareId], foreignColumns: [shares.userId, shares.id] }),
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

/** History (rule 2): every label change, append-only. The app role can insert and read, never update or delete. */
export const labelEvents = pgTable(
  "label_events",
  {
    id: id(),
    userId: userId(),
    actor: actor("actor").notNull(),
    /** Which table the change was to (labels, shares, links, on_me_marks, transfer_pairs, categories). */
    entity: text("entity").notNull(),
    entityId: uuid("entity_id").notNull(),
    /** The row the change was about, when there is one. */
    transactionId: uuid("transaction_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }),
    index("label_events_user_created_idx").on(t.userId, t.createdAt),
    index("label_events_entity_idx").on(t.entityId),
  ],
);

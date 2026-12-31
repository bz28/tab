import type { PlaidAccount, PlaidApi, PlaidTransaction, SyncPage, WebhookKey } from "@/lib/server/plaid/api";
import { PlaidApiError } from "@/lib/server/plaid/api";

/**
 * A fake Plaid bank for tests: it keeps a list of changes (added, modified,
 * removed) and serves them through syncTransactions like Plaid does, a page at
 * a time with a cursor. Every id and token is made up.
 */
export class FakeBank implements PlaidApi {
  readonly accountList: PlaidAccount[] = [];
  private changes: ({ kind: "added" | "modified"; t: PlaidTransaction } | { kind: "removed"; id: string })[] = [];
  private failures: string[] = [];
  pageSize = 100;
  /** What Plaid says about its first pull of the history (transactions_update_status); none: it doesn't say. */
  updateStatus: string | undefined = undefined;
  /** Every sync call's cursor, in order. */
  readonly cursorsAsked: (string | null)[] = [];
  readonly removedTokens: string[] = [];
  /** The access token this bank accepts (one item). */
  accessToken = "access-sandbox-fake-00000000-0000-0000-0000-000000000000";
  plaidItemId = "fake-item-1";

  account(id: string, name: string, mask: string | null, type = "depository", subtype = "checking"): this {
    this.accountList.push({ account_id: id, name, mask, official_name: null, type, subtype, balances: { iso_currency_code: "USD" } } as unknown as PlaidAccount);
    return this;
  }
  add(...ts: PlaidTransaction[]): this {
    for (const t of ts) this.changes.push({ kind: "added", t });
    return this;
  }
  modify(...ts: PlaidTransaction[]): this {
    for (const t of ts) this.changes.push({ kind: "modified", t });
    return this;
  }
  remove(...ids: string[]): this {
    for (const id of ids) this.changes.push({ kind: "removed", id });
    return this;
  }
  /** The next sync call fails with this Plaid error code. */
  failNext(code: string): this {
    this.failures.push(code);
    return this;
  }

  async createLinkToken({ accessToken }: { userId: string; accessToken?: string }) {
    return accessToken ? "link-sandbox-update-fake" : "link-sandbox-fake";
  }
  async exchangePublicToken(publicToken: string) {
    if (!publicToken.startsWith("public-sandbox-")) throw new PlaidApiError("INVALID_PUBLIC_TOKEN");
    return { accessToken: this.accessToken, plaidItemId: this.plaidItemId };
  }
  async institution() {
    return { id: "ins_56", name: "Chase" };
  }
  async accounts(accessToken: string) {
    if (accessToken !== this.accessToken) throw new PlaidApiError("INVALID_ACCESS_TOKEN");
    return this.accountList;
  }
  async syncTransactions(accessToken: string, cursor: string | null): Promise<SyncPage> {
    this.cursorsAsked.push(cursor);
    if (this.down) throw new PlaidApiError(this.down);
    if (accessToken !== this.accessToken) throw new PlaidApiError("INVALID_ACCESS_TOKEN");
    const failure = this.failures.shift();
    if (failure) throw new PlaidApiError(failure);
    const start = cursor ? Number(cursor.replace("cursor-", "")) : 0;
    const slice = this.changes.slice(start, start + this.pageSize);
    const end = start + slice.length;
    return {
      added: slice.flatMap((c) => (c.kind === "added" ? [c.t] : [])),
      modified: slice.flatMap((c) => (c.kind === "modified" ? [c.t] : [])),
      removed: slice.flatMap((c) => (c.kind === "removed" ? [{ transaction_id: c.id }] : [])),
      accounts: this.accountList,
      next_cursor: `cursor-${end}`,
      has_more: end < this.changes.length,
      ...(this.updateStatus ? { update_status: this.updateStatus } : {}),
    };
  }
  /** Plaid can't be reached: every call fails with this code (a 5xx, a timeout). */
  down: string | null = null;
  async removeItem(accessToken: string) {
    if (this.down) throw new PlaidApiError(this.down);
    if (accessToken !== this.accessToken) throw new PlaidApiError("INVALID_ACCESS_TOKEN");
    this.removedTokens.push(accessToken);
  }
  async webhookKey(): Promise<WebhookKey> {
    throw new PlaidApiError("INVALID_WEBHOOK_VERIFICATION_KEY_ID");
  }
}

/** A Plaid transaction with every field Plaid sends, from the few a test cares about. Amounts are Plaid's: dollars, money out positive. */
export function plaidTxn(t: {
  id: string;
  account: string;
  amount: number;
  name: string;
  date: string;
  authorizedDate?: string;
  pending?: boolean;
  pendingId?: string;
  category?: string;
  /** Plaid's finer category (FOOD_AND_DRINK_COFFEE); without one, `${category}_OTHER`. */
  detailed?: string;
  logo?: string;
}): PlaidTransaction {
  return {
    account_id: t.account,
    account_owner: null,
    amount: t.amount,
    authorized_date: t.authorizedDate ?? t.date,
    authorized_datetime: null,
    category: null,
    category_id: null,
    check_number: null,
    counterparties: [],
    date: t.date,
    datetime: null,
    iso_currency_code: "USD",
    location: { address: null, city: null, country: null, lat: null, lon: null, postal_code: null, region: null, store_number: null },
    logo_url: t.logo ?? null,
    merchant_entity_id: null,
    merchant_name: t.name,
    name: t.name,
    payment_channel: "in store",
    payment_meta: { by_order_of: null, payee: null, payer: null, payment_method: null, payment_processor: null, ppd_id: null, reason: null, reference_number: null },
    pending: t.pending ?? false,
    pending_transaction_id: t.pendingId ?? null,
    personal_finance_category: t.category ? { primary: t.category, detailed: t.detailed ?? `${t.category}_OTHER`, confidence_level: "HIGH" } : null,
    transaction_code: null,
    transaction_id: t.id,
    transaction_type: "place",
    unofficial_currency_code: null,
    website: null,
  } as unknown as PlaidTransaction;
}

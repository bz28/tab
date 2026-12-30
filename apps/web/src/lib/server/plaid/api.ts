import "server-only";
import { Plaid, PlaidClient, PlaidError, PlaidTimeoutError } from "plaid";

/**
 * The few Plaid calls Tab makes, behind one small interface so tests can hand
 * the sync a fake bank. Nothing here logs, and an error carries only Plaid's
 * error code: never the request (which holds the access token) or the body.
 */
export interface PlaidApi {
  /** A one-time token for Plaid's sign-in window; with an access token, it reopens that login (update mode). */
  createLinkToken(input: { userId: string; accessToken?: string }): Promise<string>;
  exchangePublicToken(publicToken: string): Promise<{ accessToken: string; plaidItemId: string }>;
  institution(accessToken: string): Promise<{ id: string | null; name: string | null }>;
  /** The login's accounts (names and last four digits), to spot a login Tab already has. */
  accounts(accessToken: string): Promise<PlaidAccount[]>;
  syncTransactions(accessToken: string, cursor: string | null): Promise<SyncPage>;
  removeItem(accessToken: string): Promise<void>;
  /** Plaid's public key (a JWK) for webhooks signed with key id `kid`. */
  webhookKey(kid: string): Promise<WebhookKey>;
}

export type PlaidTransaction = Plaid.Transaction;
export type PlaidAccount = Plaid.AccountBase;

export interface SyncPage {
  added: PlaidTransaction[];
  modified: PlaidTransaction[];
  removed: { transaction_id: string }[];
  accounts: PlaidAccount[];
  next_cursor: string;
  has_more: boolean;
  /**
   * How far Plaid's first pull of the login's history has got (Plaid's
   * transactions_update_status): NOT_READY (nothing yet), INITIAL_UPDATE_COMPLETE
   * (the last 30 days), HISTORICAL_UPDATE_COMPLETE (all of it). None: Plaid didn't say.
   */
  update_status?: string;
}

export interface WebhookKey {
  alg: string;
  crv: string;
  kid: string;
  kty: string;
  use: string;
  x: string;
  y: string;
  /** Unix seconds; a key Plaid has rotated out has one. */
  expired_at: number | null;
}

/** A failed Plaid call: only its error code (e.g. ITEM_LOGIN_REQUIRED). */
export class PlaidApiError extends Error {
  constructor(readonly code: string) {
    super(`Plaid error ${code}`);
    this.name = "PlaidApiError";
  }
}

/** Login expired or changed at the bank: the user signs in again through Plaid (E9). */
export const LOGIN_REQUIRED = "ITEM_LOGIN_REQUIRED";
/** The cursor's update changed while paging: start the whole loop again (Plaid's rule, E8). */
export const MUTATION_DURING_PAGINATION = "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION";

/** Plaid didn't answer within PLAID_TIMEOUT_SECONDS: the login's sync stops there, kept as its sync_error, and the others go on. */
export const TIMEOUT = "TIMEOUT";
/** How long one Plaid call may take: well inside the daily sync's 300 seconds, so one slow bank can't use them all up. */
export const PLAID_TIMEOUT_SECONDS = 30;

async function call<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof PlaidTimeoutError) throw new PlaidApiError(TIMEOUT);
    if (error instanceof PlaidError) {
      const body = error.body as { error_code?: unknown } | null | undefined;
      throw new PlaidApiError(typeof body?.error_code === "string" ? body.error_code : `HTTP_${error.statusCode ?? "UNKNOWN"}`);
    }
    throw new PlaidApiError("NETWORK");
  }
}

const ENVIRONMENTS = { sandbox: "https://sandbox.plaid.com", production: "https://production.plaid.com" } as const;

/**
 * Where an OAuth bank (Chase, and most big banks) sends you back after you
 * sign in on its own site: the Accounts screen, which picks Plaid's window up
 * again (use-plaid-window.tsx). AUTH_URL + /accounts, which must also be listed
 * under Allowed redirect URIs in Plaid's dashboard (docs/deploy.md). Plaid
 * takes only https, so a plain-http AUTH_URL (local dev) sends none and OAuth
 * banks aren't offered there; in production that's a setup mistake, refused.
 */
export function oauthRedirectUri(env: Record<string, string | undefined>): string | undefined {
  if (!env.AUTH_URL) return undefined;
  const base = new URL(env.AUTH_URL);
  if (base.protocol === "https:") return new URL("/accounts", base.origin).toString();
  if (env.PLAID_ENV === "production") throw new Error("PLAID_ENV=production needs an https AUTH_URL: OAuth banks return there");
  return undefined;
}

/**
 * The real Plaid, from env: PLAID_CLIENT_ID, PLAID_SECRET, PLAID_ENV (sandbox
 * during the build), PLAID_WEBHOOK_URL (where Plaid pings new data; none
 * locally), and AUTH_URL for OAuth banks' way back (oauthRedirectUri).
 * PLAID_BASE_URL replaces Plaid's address, for the end-to-end tests'
 * local fake bank only.
 */
export function plaidFromEnv(env: Record<string, string | undefined> = process.env, timeoutSeconds = PLAID_TIMEOUT_SECONDS): PlaidApi {
  const clientId = env.PLAID_CLIENT_ID;
  const secret = env.PLAID_SECRET;
  const environment = ENVIRONMENTS[env.PLAID_ENV as keyof typeof ENVIRONMENTS];
  if (!clientId || !secret || !environment) throw new Error("Plaid isn't set up: PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV (sandbox or production)");
  const client = new PlaidClient({ clientId, secret, ...(env.PLAID_BASE_URL ? { baseUrl: env.PLAID_BASE_URL } : { environment }), logging: { silent: true }, timeoutInSeconds: timeoutSeconds });
  const webhook = env.PLAID_WEBHOOK_URL || undefined;
  const redirectUri = oauthRedirectUri(env);

  return {
    async createLinkToken({ userId, accessToken }) {
      const res = await call(
        client.link.createToken({
          client_name: "Tab",
          language: "en",
          country_codes: ["US"],
          user: { client_user_id: userId },
          ...(accessToken ? { access_token: accessToken } : { products: ["transactions"], transactions: { days_requested: 730 } }),
          ...(webhook ? { webhook } : {}),
          ...(redirectUri ? { redirect_uri: redirectUri } : {}),
        }),
      );
      return res.link_token;
    },
    async exchangePublicToken(publicToken) {
      const res = await call(client.item.exchangePublicToken({ public_token: publicToken }));
      return { accessToken: res.access_token, plaidItemId: res.item_id };
    },
    async institution(accessToken) {
      const { item } = await call(client.item.get({ access_token: accessToken }));
      const id = item.institution_id ?? null;
      if (!id) return { id: null, name: item.institution_name ?? null };
      const res = await call(client.institutions.getById({ institution_id: id, country_codes: ["US"] }));
      return { id, name: res.institution.name };
    },
    async accounts(accessToken) {
      return (await call(client.accounts.get({ access_token: accessToken }))).accounts;
    },
    async syncTransactions(accessToken, cursor) {
      const res = await call(client.transactions.sync({ access_token: accessToken, ...(cursor ? { cursor } : {}), count: 500 }));
      return {
        added: res.added,
        modified: res.modified,
        removed: res.removed,
        accounts: res.accounts,
        next_cursor: res.next_cursor,
        has_more: res.has_more,
        update_status: res.transactions_update_status,
      };
    },
    async removeItem(accessToken) {
      await call(client.item.remove({ access_token: accessToken }));
    },
    async webhookKey(kid) {
      const res = await call(client.webhook.getVerificationKey({ key_id: kid }));
      return res.key as WebhookKey;
    },
  };
}

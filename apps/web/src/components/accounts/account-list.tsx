"use client";

import { CreditCard, Landmark, Plus, RefreshCw, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { type AccountKind, type AccountView, loginPayments, type LoginView } from "@/components/accounts/account";
import { DisconnectDialog, type HistoryChoice } from "@/components/accounts/disconnect-dialog";
import { syncNotice, type SyncResult } from "@/components/accounts/sync-words";
import { usePlaidWindow } from "@/components/accounts/use-plaid-window";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const icons = { checking: Landmark, card: CreditCard, venmo: Wallet } satisfies Record<AccountKind, unknown>;

/** POSTs to one of Tab's Plaid routes; false when it didn't work. */
async function post(path: string, body: unknown): Promise<boolean> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  return res?.ok ?? false;
}

/** Asks one login to sync now; the route answers with the login as its row will show it (sync-words.ts). */
async function syncLogin(login: LoginView): Promise<SyncResult> {
  const res = await fetch("/api/plaid/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId: login.itemId }) }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { added?: unknown; wait?: unknown; login?: LoginView } | null;
  return {
    bank: login.bank,
    added: typeof body?.added === "number" ? body.added : 0,
    ...(typeof body?.wait === "number" ? { wait: body.wait } : {}),
    // 404: disconnected meanwhile (another tab). No answer at all (offline): a try that can be made again.
    status: res?.status === 404 ? undefined : (body?.login?.status ?? null),
  };
}

/** A login Sync now can help: connected, not waiting on your sign-in, and not one that can't sync again. */
const syncable = (l: LoginView) =>
  l.status.kind !== "disconnected" && l.status.kind !== "signInAgain" && !(l.status.kind === "failed" && !l.status.retrying);

/**
 * Every bank login, under its bank's name, with its accounts: the login's
 * state (login-state.ts: up to date, pulling, checking now, sign in again,
 * failed, or disconnected) and its one action, since a login syncs, signs in
 * again and disconnects as one. A state stays until a later sync changes it.
 * Connect a bank and Reconnect open Plaid's own window; the server keeps what
 * Plaid hands back, and the screen just refreshes.
 */
export function AccountList({ logins }: { logins: LoginView[] }) {
  const router = useRouter();
  const [disconnecting, setDisconnecting] = useState<LoginView | null>(null);
  const [notice, setNotice] = useState("");
  const plaid = usePlaidWindow({
    logins,
    onConnected: () => {
      setNotice("Connected. Your payments are on their way.");
      router.refresh();
    },
    onReconnected: (login) => {
      setNotice(`${login.bank} is syncing again. Nothing was lost.`);
      router.refresh();
    },
    onError: (message, changed) => {
      setNotice(message);
      // A login Plaid can't reopen is now kept as "Can't sync any more": show it at once, not at the next poll.
      if (changed) router.refresh();
    },
  });

  // Logins being checked right now (Sync now, or one login's Retry).
  const [checking, setChecking] = useState<Set<string>>(new Set());
  const syncing = logins.filter((l) => l.status.kind !== "disconnected");
  const stopped = logins.filter((l) => l.status.kind === "disconnected");
  const toSync = syncing.filter(syncable);

  /** Asks each login for what Plaid has, all at once; each says "Checking now…" until its answer is back. */
  const syncLogins = async (items: LoginView[]) => {
    setChecking((c) => new Set([...c, ...items.map((l) => l.itemId)]));
    setNotice("");
    const results = await Promise.all(
      items.map(async (login) => {
        const result = await syncLogin(login);
        setChecking((c) => new Set([...c].filter((x) => x !== login.itemId)));
        return result;
      }),
    );
    setNotice(syncNotice(results));
    router.refresh();
  };

  const disconnect = async (login: LoginView, history: HistoryChoice) => {
    setDisconnecting(null);
    if (!(await post("/api/plaid/disconnect", { itemId: login.itemId, history }))) {
      // Only Tab's own save can fail (Plaid's part never stops it): show where things stand.
      setNotice(`Couldn't finish for ${login.bank}: Tab didn't answer. Try again.`);
      router.refresh();
      return;
    }
    setNotice(
      login.status.kind === "disconnected"
        ? `${login.bank}'s history is deleted.`
        : history === "delete"
          ? `${login.bank} is disconnected and its history is deleted.`
          : `${login.bank} is disconnected. Its history stays in Tab.`,
    );
    router.refresh();
  };

  const busy = checking.size > 0;
  const connectButton = (
    <Button variant={toSync.length > 0 ? "secondary" : "default"} onClick={() => plaid.connect()} disabled={plaid.busy}>
      <Plus aria-hidden />
      Connect a bank
    </Button>
  );
  // Never disabled: tapped while checking, it says so.
  const syncButton = (
    <Button onClick={() => (busy ? setNotice("Checking your banks now…") : void syncLogins(toSync))} data-testid="sync-now">
      <RefreshCw aria-hidden className={cn(busy && "animate-spin motion-reduce:animate-none")} />
      {busy ? "Checking…" : "Sync now"}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Accounts"
        action={
          logins.length > 0 ? (
            <span className="hidden gap-2 md:flex">
              {connectButton}
              {toSync.length > 0 && syncButton}
            </span>
          ) : undefined
        }
      />

      <p role="status" className={cn("text-caption text-muted-foreground", !notice && "sr-only")}>
        {notice}
      </p>

      {logins.length === 0 ? (
        <EmptyState title="Connect your first account" action={connectButton}>
          <p>Tab pulls in your bank, card and Venmo payments, read-only.</p>
        </EmptyState>
      ) : (
        <>
          {syncing.length > 0 && (
            <ul className="flex flex-col gap-3">
              {syncing.map((login) => (
                <LoginCard
                  key={login.itemId}
                  login={login}
                  checking={checking.has(login.itemId)}
                  onRetry={() => void syncLogins([login])}
                  onReconnect={() => plaid.reconnect(login)}
                  onDisconnect={() => setDisconnecting(login)}
                />
              ))}
            </ul>
          )}
          {/* On a phone the buttons sit under the list, in thumb's reach. */}
          <div className="grid grid-cols-2 gap-2 md:hidden [&>*]:w-full">
            {toSync.length > 0 ? syncButton : null}
            {connectButton}
          </div>
          {toSync.length > 0 && (
            <p data-testid="sync-copy" className="text-caption text-muted-foreground">
              Tab checks your bank a few times a day and every morning; Sync now checks right away. A new purchase can still take a day to reach your bank&apos;s feed.
            </p>
          )}
          {stopped.length > 0 && (
            <section aria-labelledby="not-syncing" className="flex flex-col gap-2">
              <h2 id="not-syncing" className="px-1 text-caption font-medium text-muted-foreground">No longer syncing</h2>
              <ul className="flex flex-col gap-3">
                {stopped.map((login) => (
                  <LoginCard key={login.itemId} login={login} heading="h3" onDisconnect={() => setDisconnecting(login)} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {plaid.window}

      <DisconnectDialog login={disconnecting} onCancel={() => setDisconnecting(null)} onConfirm={(login, history) => void disconnect(login, history)} />
    </div>
  );
}

/**
 * One bank login: its bank's name, its state and its one action (Retry,
 * Reconnect or Disconnect), then each account on it with its payments.
 */
function LoginCard({
  login,
  heading: Heading = "h2",
  checking = false,
  onRetry,
  onReconnect,
  onDisconnect,
}: {
  login: LoginView;
  heading?: "h2" | "h3";
  checking?: boolean;
  onRetry?: () => void;
  onReconnect?: () => void;
  onDisconnect: () => void;
}) {
  const { status, bank } = login;
  const gone = status.kind === "disconnected";
  // A login that can't sync again: Disconnect is the way on, so it's the login's button, not the quiet one on the right.
  const lost = status.kind === "failed" && !status.retrying;
  const retry = status.kind === "failed" && status.retrying && !checking;
  const disconnectLabel = gone ? "Delete history" : "Disconnect";
  const disconnectButton = (quiet: boolean) => (
    <Button
      variant={quiet ? "ghost" : "outline"}
      size="sm"
      className={cn(quiet && "text-muted-foreground hover:text-destructive md:-mr-2")}
      onClick={onDisconnect}
      aria-label={gone ? `Delete history for ${bank}` : `Disconnect ${bank}`}
    >
      {disconnectLabel}
    </Button>
  );
  const headingId = `login-${login.itemId}`;
  return (
    <li className="overflow-hidden rounded-xl border bg-card" data-testid="login" aria-labelledby={headingId}>
      <div className="flex items-start gap-3 p-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <Heading id={headingId} data-testid="login-bank" className={cn("text-title font-semibold", gone && "text-muted-foreground")}>
            {bank}
          </Heading>
          {checking ? (
            <span className="text-caption text-muted-foreground" data-testid="sync-status" role="status">
              Checking now…
            </span>
          ) : (
            <Status login={login} />
          )}
          {(status.kind === "failed" || status.kind === "signInAgain") && (
            <span data-testid="sync-why" className="mt-1 text-caption text-muted-foreground">
              {status.why}
              {status.kind === "failed" && ` Last tried ${status.tried}.`}
            </span>
          )}
          {/* What to do, in one row; on a phone the quiet Disconnect joins it, so the text keeps the card's width. */}
          <span className={cn("mt-2 flex flex-wrap items-center gap-2", !(retry || status.kind === "signInAgain" || lost) && "md:hidden")}>
            {retry && (
              <Button variant="outline" size="sm" onClick={onRetry} aria-label={`Retry syncing ${bank}`}>
                Retry
              </Button>
            )}
            {status.kind === "signInAgain" && (
              <Button variant="outline" size="sm" onClick={onReconnect} aria-label={`Reconnect ${bank}`}>
                Reconnect
              </Button>
            )}
            {lost && disconnectButton(false)}
            {/* Alone in the row, its label lines up with the text above (pulled left by its padding); after Retry or Reconnect it keeps the gap. */}
            {!lost && <span className="first:-ml-3 md:hidden">{disconnectButton(true)}</span>}
          </span>
        </div>
        {!lost && <span className="hidden md:block">{disconnectButton(true)}</span>}
      </div>
      <ul className="divide-y border-t" aria-label={`${bank}'s accounts`}>
        {login.accounts.map((account) => (
          <AccountRow key={account.id} account={account} gone={gone} />
        ))}
      </ul>
    </li>
  );
}

/** One account on a login: what it is and its payments so far, and any rows Tab couldn't read. */
function AccountRow({ account, gone }: { account: AccountView; gone: boolean }) {
  const Icon = icons[account.kind];
  // Icon and text start at the top, so a taller account (a note under it) keeps them level with the name.
  return (
    <li className="flex items-start gap-3 px-4 py-3" data-testid="account-row">
      <span
        data-testid="account-icon"
        className={cn("flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary", gone && "text-muted-foreground")}
      >
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span data-testid="account-name" className={cn("truncate font-medium", gone && "text-muted-foreground")}>
          {account.name}
          {account.mask && <span className="font-normal text-muted-foreground"> ··{account.mask}</span>}
        </span>
        <span className="text-caption tabular-nums text-muted-foreground">{paymentsWord(account.payments)}</span>
        {account.attention.map((line) => (
          <span key={line} role="note" className="mt-1 text-caption text-attention">
            {line}
          </span>
        ))}
      </div>
    </li>
  );
}

const dot = "mt-[0.4em] inline-block size-1.5 shrink-0 rounded-full";

/**
 * The login's state: a word for it on its own line (with its dot), then what
 * goes with it (the last good sync, payments so far) on the next, so a phone
 * never breaks a phrase across the dot.
 */
function Status({ login }: { login: LoginView }) {
  const { status } = login;
  const block = (word: string, tone: "attention" | "positive" | "quiet" | "pulse", detail: string | null, live = false) => (
    <span className="flex flex-col text-caption text-muted-foreground" data-testid="sync-status" role={live ? "status" : undefined}>
      <span className={cn("flex items-start gap-1.5 font-medium", tone === "attention" ? "text-attention" : "text-foreground")}>
        <span
          className={cn(dot, tone === "attention" ? "bg-attention" : tone === "positive" ? "bg-positive" : tone === "pulse" ? "animate-pulse bg-link" : "bg-muted-foreground/50")}
          aria-hidden
        />
        {word}
      </span>
      {detail && <span className="tabular-nums">{detail}</span>}
    </span>
  );
  switch (status.kind) {
    case "disconnected":
      return <span className="text-caption text-muted-foreground" data-testid="sync-status">History kept · last synced {login.lastSynced}</span>;
    case "signInAgain":
      return block("Sign in again to keep syncing", "attention", `Last synced ${login.lastSynced}`);
    case "failed":
      return block(status.retrying ? "Couldn't sync" : "Can't sync any more", "attention", `Last synced ${login.lastSynced}`);
    case "syncing":
      return (
        <span className="text-caption text-muted-foreground" data-testid="sync-status" role="status">
          Checking now…
        </span>
      );
    case "pulling": {
      // Plaid's first pull takes a few minutes and arrives in parts; that's normal, not an error.
      const payments = loginPayments(login);
      return block(`Pulling your ${login.bank} history…`, "pulse", payments > 0 ? `${paymentsWord(payments)} so far` : "This can take a few minutes", true);
    }
    case "ok":
      return status.upToDate ? block("Up to date", "positive", `Synced ${login.lastSynced}`) : block(`Last synced ${login.lastSynced}`, "quiet", null);
  }
}

const count = new Intl.NumberFormat("en-US");
/** "2,637 payments", "1 payment". */
export const paymentsWord = (n: number) => `${count.format(n)} ${n === 1 ? "payment" : "payments"}`;

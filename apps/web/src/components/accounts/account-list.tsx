"use client";

import { CreditCard, Landmark, Plus, RefreshCw, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { type AccountKind, displayName, type AccountView } from "@/components/accounts/account";
import { DisconnectDialog, type HistoryChoice } from "@/components/accounts/disconnect-dialog";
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

/** What asking one login to sync now came to (the sync route's answer). */
type SyncAnswer = { ok: true; added: number } | { ok: false; wait?: number; reconnect?: boolean; retrying?: boolean };

async function syncLogin(itemId: string): Promise<SyncAnswer> {
  const res = await fetch("/api/plaid/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId }) }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { added?: unknown; wait?: unknown; reconnect?: unknown; retrying?: unknown } | null;
  if (res?.ok) return { ok: true, added: typeof body?.added === "number" ? body.added : 0 };
  return {
    ok: false,
    ...(typeof body?.wait === "number" ? { wait: body.wait } : {}),
    ...(body?.reconnect === true ? { reconnect: true } : {}),
    // No answer at all (offline): a try that can be made again.
    retrying: body?.retrying !== false,
  };
}

/** "3 new payments", "1 new payment". */
const newPayments = (n: number) => `${n} new ${n === 1 ? "payment" : "payments"}`;

/** "Chase Checking", "Chase Checking and Chase Sapphire": the accounts a login's answer is about, as the list names them. */
const namesOf = (accounts: AccountView[], itemId: string) => {
  const names = accounts.filter((a) => a.itemId === itemId).map((a) => a.name);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "Your bank");
};

/** What Sync now's notice says for one login's answer; the account's own row says why. */
function answerWords(names: string, answer: SyncAnswer): string | null {
  if (answer.ok) return null;
  if (answer.wait) return `${names} was just checked: try again in ${answer.wait} ${answer.wait === 1 ? "second" : "seconds"}.`;
  if (answer.reconnect) return `${names} needs you to sign in again.`;
  return answer.retrying ? `${names} didn't sync. Tab tries again on its own.` : `${names} can't sync any more: see below.`;
}

/** A login Sync now can help: connected, not waiting on your sign-in, and not one that can't sync again. */
const syncable = (a: AccountView) =>
  a.state.kind !== "disconnected" && a.state.kind !== "signInAgain" && !(a.state.kind === "failed" && !a.state.retrying);

/**
 * Every connected account, with its login's state (login-state.ts: up to
 * date, pulling, checking now, sign in again, failed, or disconnected), which
 * stays until a later sync changes it. Connect a bank and Reconnect open
 * Plaid's own window; the server keeps what Plaid hands back, and the screen
 * just refreshes.
 */
export function AccountList({ accounts }: { accounts: AccountView[] }) {
  const router = useRouter();
  const [disconnecting, setDisconnecting] = useState<AccountView | null>(null);
  const [notice, setNotice] = useState("");
  const plaid = usePlaidWindow({
    accounts,
    onConnected: () => {
      setNotice("Connected. Your payments are on their way.");
      router.refresh();
    },
    onReconnected: (account) => {
      setNotice(`${account.name} is syncing again. Nothing was lost.`);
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
  const syncing = accounts.filter((account) => account.state.kind !== "disconnected");
  const logins = [...new Set(syncing.filter(syncable).map((a) => a.itemId))];

  /** Asks each login for what Plaid has, all at once; each row says "Checking now…" until its answer is back. */
  const syncLogins = async (items: string[]) => {
    setChecking((c) => new Set([...c, ...items]));
    setNotice("");
    const answers = await Promise.all(
      items.map(async (id) => {
        const answer = await syncLogin(id);
        setChecking((c) => new Set([...c].filter((x) => x !== id)));
        return { id, answer };
      }),
    );
    const added = answers.reduce((n, a) => n + (a.answer.ok ? a.answer.added : 0), 0);
    const problems = answers.flatMap(({ id, answer }) => answerWords(namesOf(accounts, id), answer) ?? []);
    const synced = answers.some((a) => a.answer.ok);
    setNotice([synced ? (added > 0 ? `${newPayments(added)}.` : "Up to date: nothing new yet.") : null, ...problems].filter(Boolean).join(" "));
    router.refresh();
  };
  const stopped = accounts.filter((account) => account.state.kind === "disconnected");

  const disconnect = async (account: AccountView, history: HistoryChoice) => {
    setDisconnecting(null);
    if (!(await post("/api/plaid/disconnect", { itemId: account.itemId, history }))) {
      // Only Tab's own save can fail (Plaid's part never stops it): show where things stand.
      setNotice(`Couldn't finish for ${account.name}: Tab didn't answer. Try again.`);
      router.refresh();
      return;
    }
    setNotice(
      account.state.kind === "disconnected"
        ? `${account.name}'s history is deleted.`
        : history === "delete"
          ? `${account.name} is disconnected and its history is deleted.`
          : `${account.name} is disconnected. Its history stays in Tab.`,
    );
    router.refresh();
  };

  const busy = checking.size > 0;
  const connectButton = (
    <Button variant={logins.length > 0 ? "secondary" : "default"} onClick={() => plaid.connect()} disabled={plaid.busy}>
      <Plus aria-hidden />
      Connect a bank
    </Button>
  );
  // Never disabled: tapped while checking, it says so.
  const syncButton = (
    <Button onClick={() => (busy ? setNotice("Checking your banks now…") : void syncLogins(logins))} data-testid="sync-now">
      <RefreshCw aria-hidden className={cn(busy && "animate-spin motion-reduce:animate-none")} />
      {busy ? "Checking…" : "Sync now"}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Accounts"
        action={
          accounts.length > 0 ? (
            <span className="hidden gap-2 md:flex">
              {connectButton}
              {logins.length > 0 && syncButton}
            </span>
          ) : undefined
        }
      />

      <p role="status" className={cn("text-caption text-muted-foreground", !notice && "sr-only")}>
        {notice}
      </p>

      {accounts.length === 0 ? (
        <EmptyState title="Connect your first account" action={connectButton}>
          <p>Tab pulls in your bank, card and Venmo payments, read-only.</p>
        </EmptyState>
      ) : (
        <>
          {syncing.length > 0 && (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {syncing.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  checking={checking.has(account.itemId)}
                  onRetry={() => void syncLogins([account.itemId])}
                  onReconnect={() => plaid.reconnect(account)}
                  onDisconnect={() => setDisconnecting(account)}
                />
              ))}
            </ul>
          )}
          {/* On a phone the buttons sit under the list, in thumb's reach. */}
          <div className="grid grid-cols-2 gap-2 md:hidden [&>*]:w-full">
            {logins.length > 0 ? syncButton : null}
            {connectButton}
          </div>
          {logins.length > 0 && (
            <p data-testid="sync-copy" className="text-caption text-muted-foreground">
              Tab checks your bank a few times a day and every morning; Sync now checks right away. A new purchase can still take a day to reach your bank&apos;s feed.
            </p>
          )}
          {stopped.length > 0 && (
            <section aria-labelledby="not-syncing" className="flex flex-col gap-2">
              <h2 id="not-syncing" className="px-1 text-caption font-medium text-muted-foreground">No longer syncing</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {stopped.map((account) => (
                  <AccountRow key={account.id} account={account} onDisconnect={() => setDisconnecting(account)} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {plaid.window}

      <DisconnectDialog account={disconnecting} onCancel={() => setDisconnecting(null)} onConfirm={(account, history) => void disconnect(account, history)} />
    </div>
  );
}

function AccountRow({
  account,
  checking = false,
  onRetry,
  onReconnect,
  onDisconnect,
}: {
  account: AccountView;
  checking?: boolean;
  onRetry?: () => void;
  onReconnect?: () => void;
  onDisconnect: () => void;
}) {
  const Icon = icons[account.kind];
  const name = displayName(account);
  const { state } = account;
  const gone = state.kind === "disconnected";
  // A login that can't sync again: Disconnect is the way on, so it's the row's button, not the quiet one on the right.
  const lost = state.kind === "failed" && !state.retrying;
  const retry = state.kind === "failed" && state.retrying && !checking;
  const disconnectLabel = gone ? "Delete history" : "Disconnect";
  const disconnectButton = (quiet: boolean) => (
    <Button
      variant={quiet ? "ghost" : "outline"}
      size="sm"
      className={cn(quiet && "text-muted-foreground hover:text-destructive md:-mr-2")}
      onClick={onDisconnect}
      aria-label={`${disconnectLabel} ${name}`}
    >
      {disconnectLabel}
    </Button>
  );
  // Icon, text and button all start at the top, so a taller row (Reconnect) keeps them level with the name.
  return (
    <li className="flex items-start gap-3 p-4" data-testid="account-row">
      <span
        data-testid="account-icon"
        className={cn("flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary", gone && "text-muted-foreground")}
      >
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span data-testid="account-name" className={cn("font-medium", gone && "text-muted-foreground")}>
          {account.name}
          {account.mask && <span className="font-normal text-muted-foreground"> ··{account.mask}</span>}
        </span>
        {checking ? (
          <span className="text-caption text-muted-foreground" data-testid="sync-status" role="status">
            Checking now…
          </span>
        ) : (
          <Status account={account} />
        )}
        {(state.kind === "failed" || state.kind === "signInAgain") && (
          <span data-testid="sync-why" className="mt-1 text-caption text-muted-foreground">
            {state.why}
            {state.kind === "failed" && ` Last tried ${state.tried}.`}
          </span>
        )}
        {account.attention.map((line) => (
          <span key={line} role="note" className="mt-1 text-caption text-attention">
            {line}
          </span>
        ))}
        {/* What to do, in one row; on a phone the quiet Disconnect joins it, so the text keeps the row's width. */}
        <span className={cn("mt-2 flex flex-wrap items-center gap-2", !(retry || state.kind === "signInAgain" || lost) && "md:hidden")}>
          {retry && (
            <Button variant="outline" size="sm" onClick={onRetry} aria-label={`Retry syncing ${name}`}>
              Retry
            </Button>
          )}
          {state.kind === "signInAgain" && (
            <Button variant="outline" size="sm" onClick={onReconnect} aria-label={`Reconnect ${name}`}>
              Reconnect
            </Button>
          )}
          {lost && disconnectButton(false)}
          {/* Alone in the row, its label lines up with the text above (pulled left by its padding); after Retry or Reconnect it keeps the gap. */}
          {!lost && <span className="first:-ml-3 md:hidden">{disconnectButton(true)}</span>}
        </span>
      </div>
      {!lost && <span className="hidden md:block">{disconnectButton(true)}</span>}
    </li>
  );
}

const dot = "mt-[0.4em] inline-block size-1.5 shrink-0 rounded-full";

/**
 * The login's state: a word for it on its own line (with its dot), then what
 * goes with it (the last good sync, payments so far) on the next, so a phone
 * never breaks a phrase across the dot.
 */
function Status({ account }: { account: AccountView }) {
  const { state } = account;
  const block = (word: string, tone: "attention" | "positive" | "quiet" | "pulse", detail: string, live = false) => (
    <span className="flex flex-col text-caption text-muted-foreground" data-testid="sync-status" role={live ? "status" : undefined}>
      <span className={cn("flex items-start gap-1.5 font-medium", tone === "attention" ? "text-attention" : "text-foreground")}>
        <span
          className={cn(dot, tone === "attention" ? "bg-attention" : tone === "positive" ? "bg-positive" : tone === "pulse" ? "animate-pulse bg-link" : "bg-muted-foreground/50")}
          aria-hidden
        />
        {word}
      </span>
      <span className="tabular-nums">{detail}</span>
    </span>
  );
  switch (state.kind) {
    case "disconnected":
      return <span className="text-caption text-muted-foreground">History kept · last synced {account.lastSynced}</span>;
    case "signInAgain":
      return block("Sign in again to keep syncing", "attention", `Last synced ${account.lastSynced}`);
    case "failed":
      return block(state.retrying ? "Couldn't sync" : "Can't sync any more", "attention", `Last synced ${account.lastSynced}`);
    case "syncing":
      return (
        <span className="text-caption text-muted-foreground" data-testid="sync-status" role="status">
          Checking now…
        </span>
      );
    case "pulling":
      // Plaid's first pull takes a few minutes and arrives in parts; that's normal, not an error.
      return block(`Pulling your ${account.institution} history…`, "pulse", account.payments > 0 ? `${paymentsWord(account.payments)} so far` : "This can take a few minutes", true);
    case "ok":
      return state.upToDate
        ? block("Up to date", "positive", `${paymentsWord(account.payments)} · Synced ${account.lastSynced}`)
        : block(`Last synced ${account.lastSynced}`, "quiet", paymentsWord(account.payments));
  }
}

const count = new Intl.NumberFormat("en-US");
/** "2,637 payments", "1 payment". */
export const paymentsWord = (n: number) => `${count.format(n)} ${n === 1 ? "payment" : "payments"}`;

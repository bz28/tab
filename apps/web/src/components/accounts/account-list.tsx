"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CreditCard, Landmark, MoreHorizontal, Plus, Wallet } from "lucide-react";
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

/**
 * Every connected account, with its last sync and whether it needs a fresh
 * sign-in. Connect a bank and Reconnect open Plaid's own window; the server
 * keeps what Plaid hands back, and the screen just refreshes.
 */
export function AccountList({ accounts }: { accounts: AccountView[] }) {
  const router = useRouter();
  const [disconnecting, setDisconnecting] = useState<AccountView | null>(null);
  const [notice, setNotice] = useState("");
  const plaid = usePlaidWindow({
    accounts,
    onConnected: () => {
      setNotice("Connected. Your rows are on their way.");
      router.refresh();
    },
    onReconnected: (account) => {
      setNotice(`${account.name} is syncing again. Nothing was lost.`);
      router.refresh();
    },
    onError: setNotice,
  });

  const [retrying, setRetrying] = useState<string | null>(null);
  const retry = async (account: AccountView) => {
    setRetrying(account.itemId);
    const ok = await post("/api/plaid/sync", { itemId: account.itemId });
    setRetrying(null);
    setNotice(ok ? `${account.sync.institution} synced.` : `${account.sync.institution} still isn't syncing. Try again in a few minutes.`);
    router.refresh();
  };

  const syncing = accounts.filter((account) => account.status !== "disconnected");
  const stopped = accounts.filter((account) => account.status === "disconnected");

  const disconnect = async (account: AccountView, history: HistoryChoice) => {
    setDisconnecting(null);
    if (!(await post("/api/plaid/disconnect", { itemId: account.itemId, history }))) {
      // Plaid's access may be gone already even if deleting the history failed: show where things stand.
      setNotice(`Couldn't finish for ${account.name}. Try again.`);
      router.refresh();
      return;
    }
    setNotice(
      account.status === "disconnected"
        ? `${account.name}'s history is deleted.`
        : history === "delete"
        ? `${account.name} is disconnected and its history is deleted.`
        : `${account.name} is disconnected. Its history stays in Tab.`,
    );
    router.refresh();
  };

  const connectButton = (
    <Button onClick={() => plaid.connect()} disabled={plaid.busy}>
      <Plus aria-hidden />
      Connect a bank
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Accounts" action={accounts.length > 0 ? connectButton : undefined} />

      <p role="status" className={cn("text-caption text-muted-foreground", !notice && "sr-only")}>
        {notice}
      </p>

      {accounts.length === 0 ? (
        <EmptyState title="Connect your first account" action={connectButton}>
          <p>Tab pulls in your bank, card and Venmo rows, read-only.</p>
        </EmptyState>
      ) : (
        <>
          {syncing.length > 0 && (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {syncing.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  retrying={retrying === account.itemId}
                  onRetry={() => retry(account)}
                  onReconnect={() => plaid.reconnect(account)}
                  onDisconnect={() => setDisconnecting(account)}
                />
              ))}
            </ul>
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

      <DisconnectDialog
        account={disconnecting}
        onCancel={() => setDisconnecting(null)}
        onConfirm={disconnect}
      />
    </div>
  );
}

function AccountRow({
  account,
  retrying = false,
  onRetry,
  onReconnect,
  onDisconnect,
}: {
  account: AccountView;
  retrying?: boolean;
  onRetry?: () => void;
  onReconnect?: () => void;
  onDisconnect?: () => void;
}) {
  const Icon = icons[account.kind];
  const name = displayName(account);
  // Icon, text and menu all start at the top, so a taller row (Reconnect) keeps them level with the name.
  return (
    <li className="flex items-start gap-3 p-4" data-testid="account-row">
      <span
        data-testid="account-icon"
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary",
          account.status === "disconnected" && "text-muted-foreground",
        )}
      >
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span
          data-testid="account-name"
          className={cn("font-medium", account.status === "disconnected" && "text-muted-foreground")}
        >
          {account.name}
          {account.mask && <span className="font-normal text-muted-foreground"> ··{account.mask}</span>}
        </span>
        <Status account={account} />
        {account.attention.map((line) => (
          <span key={line} role="note" className="mt-1 text-caption text-attention">
            {line}
          </span>
        ))}
        {account.status === "connected" && account.sync.failed && (
          <Button variant="outline" size="sm" className="mt-2 w-fit" onClick={onRetry} disabled={retrying} aria-label={`Retry syncing ${name}`}>
            {retrying ? "Syncing…" : "Retry"}
          </Button>
        )}
        {account.status === "reconnect" && (
          <Button
            variant="outline"
            size="sm"
            className="mt-2 w-fit"
            onClick={onReconnect}
            aria-label={`Reconnect ${name}`}
          >
            Reconnect
          </Button>
        )}
      </div>
      {onDisconnect && (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button variant="ghost" size="icon" className="-mr-2 text-muted-foreground" aria-label={`More for ${name}`}>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={4}
              className="z-50 min-w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
            >
              <DropdownMenu.Item
                onSelect={onDisconnect}
                className="tap flex h-10 cursor-default items-center rounded-md px-3 text-destructive outline-none select-none data-[highlighted]:bg-destructive-soft"
              >
                {account.status === "disconnected" ? "Delete history…" : "Disconnect…"}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </li>
  );
}

function Status({ account }: { account: AccountView }) {
  const dot = "inline-block size-1.5 shrink-0 rounded-full";
  if (account.status === "reconnect") {
    return (
      <span className="flex flex-wrap items-center gap-x-1.5 text-caption">
        <span className="flex items-center gap-1.5 font-medium text-attention">
          <span className={cn(dot, "bg-attention")} aria-hidden />
          Sign in again to keep syncing
        </span>
        <span className="text-muted-foreground">Last synced {account.lastSynced}</span>
      </span>
    );
  }
  if (account.status === "disconnected") {
    return <span className="text-caption text-muted-foreground">History kept · last synced {account.lastSynced}</span>;
  }
  const { sync } = account;
  if (sync.failed) {
    return (
      <span className="flex flex-wrap items-center gap-x-1.5 text-caption" data-testid="sync-status">
        <span className="flex items-center gap-1.5 font-medium text-attention">
          <span className={cn(dot, "bg-attention")} aria-hidden />
          The last sync didn&apos;t finish
        </span>
        <span className="text-muted-foreground">Synced {account.lastSynced}</span>
      </span>
    );
  }
  if (sync.history !== "complete") {
    // Plaid's first pull takes a few minutes and arrives in parts; that's normal, not an error.
    return (
      <span className="flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground" data-testid="sync-status" role="status">
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <span className={cn(dot, "animate-pulse bg-link")} aria-hidden />
          Pulling your {sync.institution} history…
        </span>
        <span className="tabular-nums">{sync.rows > 0 ? `${rowsWord(sync.rows)} so far` : "This can take a few minutes"}</span>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground" data-testid="sync-status">
      <span className="flex items-center gap-1.5 font-medium text-foreground">
        <span className={cn(dot, "bg-positive")} aria-hidden />
        Up to date
      </span>
      <span className="tabular-nums">· {rowsWord(sync.rows)}</span>
      <span>· Synced {account.lastSynced}</span>
    </span>
  );
}

const count = new Intl.NumberFormat("en-US");
/** "2,637 rows", "1 row". */
export const rowsWord = (n: number) => `${count.format(n)} ${n === 1 ? "row" : "rows"}`;

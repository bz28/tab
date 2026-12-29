"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CreditCard, Landmark, MoreHorizontal, Plus, Wallet } from "lucide-react";
import { useState } from "react";

import { displayName, type AccountView } from "@/components/accounts/account";
import { DisconnectDialog, type HistoryChoice } from "@/components/accounts/disconnect-dialog";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import type { AccountKind } from "@/lib/sample-data";
import { cn } from "@/lib/utils";

const icons = { checking: Landmark, card: CreditCard, venmo: Wallet } satisfies Record<AccountKind, unknown>;

// Connecting and reconnecting go through Plaid's own window, which arrives in PR 5.
const PLAID_NOT_YET = "Connecting through Plaid isn't switched on yet. It comes in the next update.";

/**
 * Every connected account, with its last sync and whether it needs a fresh
 * sign-in. Disconnecting is UI only for now: nothing is saved yet.
 */
export function AccountList({ initialAccounts }: { initialAccounts: AccountView[] }) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [disconnecting, setDisconnecting] = useState<AccountView | null>(null);
  const [notice, setNotice] = useState("");

  const syncing = accounts.filter((account) => account.status !== "disconnected");
  const stopped = accounts.filter((account) => account.status === "disconnected");

  const disconnect = (account: AccountView, history: HistoryChoice) => {
    setAccounts((all) =>
      history === "delete"
        ? all.filter((a) => a.id !== account.id)
        : all.map((a) => (a.id === account.id ? { ...a, status: "disconnected" } : a)),
    );
    setNotice(
      history === "delete"
        ? `${account.name} is disconnected and its history is deleted.`
        : `${account.name} is disconnected. Its history stays in Tab.`,
    );
    setDisconnecting(null);
  };

  const connectButton = (
    <Button onClick={() => setNotice(PLAID_NOT_YET)}>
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
                  onReconnect={() => setNotice(PLAID_NOT_YET)}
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
                  <AccountRow key={account.id} account={account} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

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
  onReconnect,
  onDisconnect,
}: {
  account: AccountView;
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
                className="flex h-10 cursor-default items-center rounded-md px-3 text-destructive outline-none select-none data-[highlighted]:bg-destructive-soft"
              >
                Disconnect…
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
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
      <span className="flex items-center gap-1.5 font-medium text-foreground">
        <span className={cn(dot, "bg-positive")} aria-hidden />
        Connected
      </span>
      <span>Synced {account.lastSynced}</span>
    </span>
  );
}

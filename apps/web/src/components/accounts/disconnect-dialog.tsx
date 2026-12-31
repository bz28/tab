"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as RadioGroup from "@radix-ui/react-radio-group";
import { useState } from "react";

import { displayName, type AccountView } from "@/components/accounts/account";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type HistoryChoice = "keep" | "delete";

const choices: { value: HistoryChoice; title: string; detail: string }[] = [
  {
    value: "keep",
    title: "Keep its history",
    detail: "Its payments, splits and links stay in Tab, marked as no longer syncing. Nothing new comes in.",
  },
  {
    value: "delete",
    title: "Delete its history",
    detail: "Its payments and everything on them (splits, links, history) leave Tab. This can't be undone.",
  },
];

/**
 * Disconnecting an account: one sheet, one choice (keep or delete its
 * history). A sheet from the bottom on a phone, a centered window on a laptop.
 */
export function DisconnectDialog({
  account,
  onCancel,
  onConfirm,
}: {
  account: AccountView | null;
  onCancel: () => void;
  onConfirm: (account: AccountView, history: HistoryChoice) => void;
}) {
  return (
    <Dialog.Root open={account !== null} onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className={cn(
            "fixed z-50 flex flex-col gap-5 bg-card p-6 shadow-xl outline-none",
            "inset-x-0 bottom-0 rounded-t-2xl pb-[calc(1.5rem+env(safe-area-inset-bottom))] data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom",
            "sm:inset-x-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:pb-6 sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=open]:zoom-in-95",
          )}
        >
          {/* Keyed by account so each opening starts from "keep". */}
          {account && <DisconnectForm key={account.id} account={account} onCancel={onCancel} onConfirm={onConfirm} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DisconnectForm({
  account,
  onCancel,
  onConfirm,
}: {
  account: AccountView;
  onCancel: () => void;
  onConfirm: (account: AccountView, history: HistoryChoice) => void;
}) {
  const [history, setHistory] = useState<HistoryChoice>("keep");
  // Already disconnected with its history kept: the one thing left is deleting that history.
  if (account.state.kind === "disconnected") {
    return (
      <>
        <div className="flex flex-col gap-1.5">
          <Dialog.Title className="text-title font-semibold">Delete {displayName(account)}&apos;s history?</Dialog.Title>
          <Dialog.Description className="text-muted-foreground">
            Its payments and everything on them (splits, links, history) leave Tab. This can&apos;t be undone.
            {account.sameLogin.length > 0 && ` ${account.sameLogin.join(" and ")}'s history goes too: same bank login.`}
          </Dialog.Description>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => onConfirm(account, "delete")}>
            Delete history
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Dialog.Title className="text-title font-semibold">Disconnect {displayName(account)}?</Dialog.Title>
        <Dialog.Description className="text-muted-foreground">
          Tab stops syncing it and gives up its Plaid access. You can connect it again later.
          {account.sameLogin.length > 0 &&
            ` ${account.sameLogin.join(" and ")} ${account.sameLogin.length > 1 ? "are" : "is"} on the same bank login, so ${account.sameLogin.length > 1 ? "they disconnect" : "it disconnects"} too.`}
        </Dialog.Description>
      </div>

      <RadioGroup.Root
        value={history}
        onValueChange={(value) => setHistory(value as HistoryChoice)}
        aria-label="What happens to its history"
        className="flex flex-col gap-2"
      >
        {choices.map((choice) => (
          <label
            key={choice.value}
            className={cn(
              "flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors",
              history === choice.value && "border-primary bg-primary-soft/50",
            )}
          >
            <RadioGroup.Item
              value={choice.value}
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-input outline-none focus-visible:ring-[3px] focus-visible:ring-ring data-[state=checked]:border-primary"
            >
              <RadioGroup.Indicator className="size-2.5 rounded-full bg-primary" />
            </RadioGroup.Item>
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{choice.title}</span>
              <span className="text-caption text-muted-foreground">{choice.detail}</span>
            </span>
          </label>
        ))}
      </RadioGroup.Root>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant={history === "delete" ? "destructive" : "default"}
          onClick={() => onConfirm(account, history)}
        >
          {history === "delete" ? "Disconnect and delete" : "Disconnect"}
        </Button>
      </div>
    </>
  );
}

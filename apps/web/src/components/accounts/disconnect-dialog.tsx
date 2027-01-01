"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as RadioGroup from "@radix-ui/react-radio-group";
import { useState } from "react";

import { accountNames, type LoginView } from "@/components/accounts/account";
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
 * Disconnecting a bank login (every account on it goes together): one
 * sheet, one choice (keep or delete its history). A sheet from the bottom on a phone, a centered window on a laptop.
 */
export function DisconnectDialog({
  login,
  onCancel,
  onConfirm,
}: {
  login: LoginView | null;
  onCancel: () => void;
  onConfirm: (login: LoginView, history: HistoryChoice) => void;
}) {
  return (
    <Dialog.Root open={login !== null} onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className={cn(
            "fixed z-50 flex flex-col gap-5 bg-card p-6 shadow-xl outline-none",
            "inset-x-0 bottom-0 rounded-t-2xl pb-[calc(1.5rem+env(safe-area-inset-bottom))] data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom",
            "sm:inset-x-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:pb-6 sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=open]:zoom-in-95",
          )}
        >
          {/* Keyed by login so each opening starts from "keep". */}
          {login && <DisconnectForm key={login.itemId} login={login} onCancel={onCancel} onConfirm={onConfirm} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DisconnectForm({
  login,
  onCancel,
  onConfirm,
}: {
  login: LoginView;
  onCancel: () => void;
  onConfirm: (login: LoginView, history: HistoryChoice) => void;
}) {
  const [history, setHistory] = useState<HistoryChoice>("keep");
  // Already disconnected with its history kept: the one thing left is deleting that history.
  const names = accountNames(login);
  const several = login.accounts.length > 1;
  if (login.status.kind === "disconnected") {
    return (
      <>
        <div className="flex flex-col gap-1.5">
          <Dialog.Title className="text-title font-semibold">Delete {login.name}&apos;s history?</Dialog.Title>
          <Dialog.Description className="text-muted-foreground">
            Payments from {names} and everything on them (splits, links, history) leave Tab. This can&apos;t be undone.
          </Dialog.Description>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => onConfirm(login, "delete")}>
            Delete history
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Dialog.Title className="text-title font-semibold">Disconnect {login.name}?</Dialog.Title>
        <Dialog.Description className="text-muted-foreground">
          Tab stops syncing {names} and gives up its Plaid access. You can connect {several ? "them" : "it"} again later.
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
          onClick={() => onConfirm(login, history)}
        >
          {history === "delete" ? "Disconnect and delete" : "Disconnect"}
        </Button>
      </div>
    </>
  );
}

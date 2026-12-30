"use client";

import { MerchantTile } from "@/components/avatar";
import { HeroMoney } from "@/components/money";
import type { Change } from "@/lib/labels/changes";
import type { DoneCard } from "@/lib/tab/review";
import { cn } from "@/lib/utils";

/** What a card hands the queue when you press one of its buttons: the change to save, and how the run counts it. */
export type CardSave = (change: Change, card: Omit<DoneCard, "entryId" | "rowId" | "at">) => void;

/** True while a person is typing in a field: the queue's letter keys stay out of the way. */
export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** A key the queue listens for, unless you're typing, a dialog is open, or a modifier is held. */
export function plainKey(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || isTyping(event.target)) return false;
  return !document.querySelector("[role=dialog]");
}

/** ↵ saves the card, unless it's on a button or link of its own (Skip, Close, a share's tick), which does that thing; a face is the card's, so ↵ saves there too. */
export function enterSaves(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || target === document.body) return true;
  if (target.hasAttribute("data-face")) return true;
  return !target.closest("button, a, [role=checkbox]");
}

/** A shortcut on a button: shown on a laptop, where there's a keyboard. */
export function Kbd({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <kbd
      aria-hidden
      className={cn(
        "hidden h-5 min-w-5 items-center justify-center rounded border px-1 font-sans text-[0.6875rem] font-medium md:inline-flex",
        dark ? "border-primary-foreground/30 text-primary-foreground/70" : "bg-card text-muted-foreground",
      )}
    >
      {children}
    </kbd>
  );
}

/** The top of every card: the merchant (or who sent it), where and when, and the amount, big. */
export function CardHead({
  title,
  logoUrl,
  tile,
  meta,
  amount,
  currency,
}: {
  title: string;
  logoUrl?: string | undefined;
  /** A face instead of the merchant's tile (money in from a friend). */
  tile?: React.ReactNode;
  meta: string;
  amount: number;
  currency: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        {tile ?? <MerchantTile name={title} logoUrl={logoUrl} size="lg" />}
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate text-title font-semibold">{title}</h2>
          <p className="truncate text-caption text-muted-foreground">{meta}</p>
        </div>
      </div>
      <p data-testid="card-amount" className="text-[3.5rem] leading-none">
        <HeroMoney cents={amount} currency={currency} signed colorIn />
      </p>
    </div>
  );
}

/** The card itself: raised paper, generous room. */
export function Card({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <section aria-label={label} data-testid="review-card" className="flex flex-col gap-5 rounded-[18px] border bg-card p-5 md:p-8">
      {children}
    </section>
  );
}

/** A quiet pill under the main button, with its key on a laptop. */
export function SideButton({ children, keyName, onClick, testId }: { children: React.ReactNode; keyName?: string; onClick: () => void; testId?: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="tap press inline-flex h-11 items-center gap-2 rounded-full bg-secondary px-4 font-semibold text-secondary-foreground transition-colors hover:bg-secondary/80 md:border md:bg-card md:font-medium md:hover:bg-accent"
    >
      {children}
      {keyName && <Kbd>{keyName}</Kbd>}
    </button>
  );
}

/** The one main button: what pressing it saves, then the next card. */
export function MainButton({ children, onClick, busy = false }: { children: React.ReactNode; onClick: () => void; busy?: boolean }) {
  return (
    <button
      type="button"
      data-testid="main-action"
      aria-busy={busy || undefined}
      onClick={onClick}
      className="tap press inline-flex h-13 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-title font-semibold text-primary-foreground hover:bg-primary/90"
    >
      {busy ? "Saving…" : children}
      <Kbd dark>↵</Kbd>
    </button>
  );
}

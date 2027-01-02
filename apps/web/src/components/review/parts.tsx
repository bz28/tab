"use client";

import { CategoryPicker } from "@/components/activity/category-picker";
import { MerchantTile } from "@/components/avatar";
import { HeroMoney } from "@/components/money";
import type { Change } from "@/lib/labels/changes";
import type { DraftView } from "@/lib/labels/drafts";
import { SAVE_CHANGES_NUMBERS } from "@/lib/labels/words";
import { cn } from "@/lib/utils";

/**
 * What a card hands the queue: the answer one of its buttons gives (drafted, then the next card), and,
 * while you change things on it without pressing a button yet, what it would answer now (kept when you
 * go Back or jump to another card, so leaving a card never loses what you did on it).
 */
export interface CardProps {
  /** The card's draft, when it has one: the card opens on it. */
  draft: DraftView | null;
  onAnswer: (answer: Change) => void;
  onWorking: (answer: Change | null) => void;
  /** The category row, which the queue keeps (it's in the draft with the answer). */
  category: React.ReactNode;
}

/**
 * The category, in the same place on every card: a full-width row under the amount. It's part of the
 * card's draft like everything else, so picking one saves nothing and counts nothing on its own.
 */
export function CategoryRow({
  value,
  touched,
  onPick,
  suggested,
  spending,
}: {
  value: string | null;
  touched: boolean;
  onPick: (id: string | null) => void;
  suggested: readonly string[];
  /** Money out: with no category it says so ("No category · pick one"), so one pass leaves none behind. */
  spending: boolean;
}) {
  const note = spending && !value ? { note: "pick one", attention: true } : { note: touched ? undefined : value ? "bank's guess" : undefined };
  return <CategoryPicker value={value} onPick={onPick} label="Category" suggested={suggested} row={note} />;
}

/** A card with an answer not saved yet says so at the top, with what it will do and Discard (To do again); a card changed underneath says why. */
export function DraftNote({ draft, what, onClear }: { draft: DraftView | null; what: string | null; onClear: () => void }) {
  if (!draft) return null;
  const look = draft.status === "look";
  return (
    <div
      role="status"
      data-testid="draft-note"
      className={cn("flex items-start gap-3 rounded-2xl px-4 py-3 text-caption", look ? "bg-attention-soft text-foreground" : "bg-primary-soft text-foreground")}
    >
      <span aria-hidden className={cn("mt-1 size-2 shrink-0 rounded-full", look ? "bg-attention" : "bg-primary")} />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">{look ? "Look again. " : "Not saved yet. "}</span>
        {look ? draft.why : what ? `You answered: ${what}. ${SAVE_CHANGES_NUMBERS}` : SAVE_CHANGES_NUMBERS}
      </p>
      <button type="button" onClick={onClear} className="hit shrink-0 font-semibold text-link underline-offset-4 hover:underline">
        Discard
      </button>
    </div>
  );
}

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
  name,
  title = name,
  logoUrl,
  tile,
  meta,
  amount,
  currency,
}: {
  /** The row's name: what its tile is drawn from, the same on every screen. */
  name: string;
  /** The heading, when it isn't just the name ("Alex Chen paid you · Zelle"). */
  title?: string;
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
        {tile ?? <MerchantTile name={name} logoUrl={logoUrl} size="lg" />}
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
    // Focusable (not in the tab order): a card picked from the list takes the keys, so ↵ answers it.
    <section aria-label={label} data-testid="review-card" tabIndex={-1} className="flex flex-col gap-5 rounded-[18px] border bg-card p-5 outline-none md:p-8">
      {children}
    </section>
  );
}

/**
 * The keys a laptop has on this card, said under it: only what this card offers (`keys`, in the order its buttons
 * are), then the queue's own (← back · → skip · Esc close). Hidden on a phone.
 */
export function KeyHints({ keys }: { keys: readonly (string | false | null | undefined)[] }) {
  const all = [...keys.filter((k): k is string => !!k), "← back", "→ skip", "Esc close"];
  return (
    <p data-testid="key-hints" className="hidden text-center text-caption text-muted-foreground md:block">
      {all.join(" · ")}
    </p>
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

/**
 * The one main button: what pressing it saves, then the next card. It's never greyed out (DESIGN.md): pressed with
 * something missing, the card says what in `problem`, right above it, where you're looking.
 */
export function MainButton({
  children,
  onClick,
  busy = false,
  problem = "",
  above,
}: {
  children: React.ReactNode;
  onClick: () => void;
  busy?: boolean;
  problem?: string;
  /** Said and asked right above the button, in view with it (what happens to the rest of a payment: `RestOfPayment`). */
  above?: React.ReactNode;
}) {
  // Sticky at the bottom of the screen: however long the card, its one action stays in view, and so does why not.
  return (
    <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-2 px-1 pt-2 before:pointer-events-none before:absolute before:inset-x-0 before:-top-4 before:bottom-0 before:-z-10 before:bg-linear-to-t before:from-background before:from-75% before:to-transparent pb-[max(0.75rem,env(safe-area-inset-bottom))]">
    {above}
    {problem && (
      <p role="alert" data-testid="main-problem" className="text-center text-caption font-medium text-attention">
        {problem}
      </p>
    )}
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
    </div>
  );
}

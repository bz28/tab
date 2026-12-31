"use client";

import { sameName } from "@tab/ledger";
import { Check, Search } from "lucide-react";
import { useEffect, useState } from "react";

import { MerchantTile } from "@/components/avatar";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { AmountInput } from "@/components/sheets/parts";
import type { Change } from "@/lib/labels/changes";
import type { Purchase } from "@/lib/labels/sheets";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { firstName } from "@/lib/tab/review";
import { formatDay } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** The money that came in, as the flow needs it. */
export interface Payment {
  id: string;
  /** Who it's from, as the row reads (a Venmo row's name is already the person). */
  name: string;
  /** What's on it not linked yet, positive cents. */
  left: number;
}

/** A purchase you ticked, with the amount you typed (none yet: Tab fills it from what's left). */
type Picked = { id: string; text: string | null };

/** What the flow would save, or what's still missing, in words. */
export type Asked = { change: Change; words: string } | { problem: string };

/**
 * "What did Sean pay you back for?" Every purchase, newest first, all
 * history, with a filter by name: no ranking, no guessing. Tick one and the
 * whole payment goes to it (or, if less, what they owe on it, or else your
 * part of it); tick several and
 * each gets an amount you can change, and it has to add up to the payment
 * ("Adds up to $47.00 ✓") unless you say to leave the rest on it. Saving is
 * one change (`paidBackFor`): the sender gets a share of each purchase and
 * the payment is linked to it, and someone new is added to People by name.
 * Refund turns the list into "Which purchase does it refund?".
 *
 * Shared by the money-in card (To review) and the Link sheet (Activity);
 * each puts its own buttons around it and calls `onAsked` with what it
 * would save.
 */
export function PaidBackFor({
  payment,
  from,
  purchases,
  people,
  refund,
  onAsked,
  onRefund,
}: {
  payment: Payment;
  /** Who sent it: the name the row gives (or the person Tab matched), editable; saving finds them by exact name, or adds them. */
  from: string;
  purchases: Purchase[];
  /** Everyone of yours by name: a name none of them has is someone new, added when you save. */
  people: string[];
  /** Pick the charge it refunds instead. */
  refund: boolean;
  onAsked: (asked: Asked) => void;
  onRefund: (purchase: Purchase) => void;
}) {
  const [name, setName] = useState(from);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [leaveRest, setLeaveRest] = useState(false);
  const who = name.trim();
  const first = firstName(who || "them");
  const needle = q.trim().toLowerCase();
  const shown = purchases.filter((p) => !needle || p.name.toLowerCase().includes(needle));
  const byId = new Map(purchases.map((p) => [p.id, p]));

  // Each pick's amount: what you typed, or what's left of the payment after the picks before it, up to what it can take.
  const amounts: (number | null)[] = [];
  let rest = payment.left;
  for (const p of picked) {
    const purchase = byId.get(p.id);
    // What they still owe on it, when they're on it; else your part of it.
    const most = purchase ? (purchase.owed > 0 ? purchase.owed : purchase.yours) : 0;
    // Nothing left to fill it with: it waits for you to type an amount (blank, not $0.00).
    const fill = Math.max(0, Math.min(rest, most));
    const amount = p.text === null ? (fill > 0 ? fill : null) : parseCents(p.text);
    amounts.push(amount);
    rest -= amount ?? 0;
  }
  const total = amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0);
  const short = payment.left - total;

  let asked: Asked;
  const bad = picked.findIndex((_, i) => amounts[i] === null || (amounts[i] ?? 0) <= 0);
  if (refund) asked = { problem: "Tap the purchase it refunds" };
  else if (!who) asked = { problem: "Say who it's from" };
  else if (picked.length === 0) asked = { problem: `Tap what ${first} paid you back for` };
  else if (bad !== -1)
    asked = {
      problem: `Type an amount for ${byId.get(picked[bad]?.id ?? "")?.name ?? "each purchase"}`,
    };
  else if (short < 0)
    asked = {
      problem: `${formatCents(-short)} over: it can't cover more than came in`,
    };
  else if (short > 0 && !leaveRest)
    asked = {
      problem: `${formatCents(short)} to go: change an amount, or leave it on the payment`,
    };
  else {
    const picks = picked.map((p, i) => ({
      rowId: p.id,
      amount: amounts[i] ?? 0,
    }));
    const names = picked.map((p) => byId.get(p.id)?.name ?? "a purchase");
    const words = `${first} paid you back ${formatCents(total)} for ${names.length === 1 ? names[0] : `${names.length} purchases`}${short > 0 ? ` · ${formatCents(short)} left` : ""}`;
    asked = {
      change: {
        kind: "paidBackFor",
        paymentRowId: payment.id,
        from: { name: who },
        picks,
        ...(short > 0 ? { leaveRest: true } : {}),
      },
      words,
    };
  }
  const key = JSON.stringify(asked);
  useEffect(() => onAsked(JSON.parse(key) as Asked), [key, onAsked]);

  const toggle = (purchase: Purchase) => {
    if (refund) return onRefund(purchase);
    setPicked((now) => (now.some((p) => p.id === purchase.id) ? now.filter((p) => p.id !== purchase.id) : [...now, { id: purchase.id, text: null }]));
  };
  const type = (id: string, text: string) => setPicked((now) => now.map((p) => (p.id === id ? { ...p, text } : p)));

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-title font-semibold">{refund ? "Which purchase does it refund?" : `What did ${first} pay you back for?`}</h3>
      {!refund && (
        <label className="flex min-h-11 items-center gap-3 text-caption text-muted-foreground">
          From
          <input
            aria-label="Who it's from"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            className="tap h-10 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 text-foreground outline-none focus:border-primary focus:ring-[3px] focus:ring-ring"
          />
        </label>
      )}
      {!refund && who && !people.some((p) => sameName(p, who)) && (
        <p data-testid="new-person" className="-mt-2 text-caption text-muted-foreground">
          {who} is new to Tab: saving adds them to People.
        </p>
      )}
      <label className="tap flex h-11 items-center gap-2 rounded-lg border border-input bg-card px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-ring">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          type="search"
          aria-label="Find a purchase"
          placeholder="Find a purchase"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
      </label>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">{purchases.length === 0 ? "No purchases yet." : `No purchase named “${q.trim()}”.`}</p>
      ) : (
        <ul aria-label="Purchases" data-testid="purchases" className="-mx-1 flex max-h-[22rem] flex-col divide-y overflow-y-auto overscroll-contain px-1">
          {shown.map((p) => {
            const at = picked.findIndex((x) => x.id === p.id);
            const on = at !== -1;
            const amount = on ? (amounts[at] ?? null) : null;
            return (
              <li key={p.id} data-testid="purchase" className="flex min-h-14 items-center gap-3 py-2">
                <button
                  type="button"
                  role={refund ? undefined : "checkbox"}
                  aria-checked={refund ? undefined : on}
                  onClick={() => toggle(p)}
                  className="tap flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                >
                  {!refund && (
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-md border",
                        on ? "border-positive bg-positive text-white" : "bg-card",
                      )}
                    >
                      {on && <Check className="size-4" strokeWidth={3} />}
                    </span>
                  )}
                  <MerchantTile name={p.name} logoUrl={p.logoUrl} size="sm" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="truncate text-caption text-muted-foreground">
                      {formatDay(p.date)}
                      {p.account ? ` · ${p.account}` : ""}
                      {p.owed > 0 ? ` · ${first} owes ${formatCents(p.owed)}` : ""}
                    </span>
                  </span>
                  {!on && <Money cents={p.amount} className="text-muted-foreground tabular-nums" />}
                </button>
                {on && (
                  <AmountInput
                    label={`Amount for ${p.name}`}
                    value={picked[at]?.text ?? (amount === null ? "" : centsInput(amount))}
                    invalid={amount === null || amount <= 0}
                    onChange={(t) => type(p.id, t)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!refund && picked.length > 0 && (
        <div className="flex flex-col gap-2 border-t pt-3">
          <p data-testid="adds-up" className="flex items-baseline justify-between gap-3 text-caption">
            {bad !== -1 ? (
              <span className="font-medium text-attention">{"problem" in asked ? asked.problem : ""}</span>
            ) : short === 0 ? (
              <span className="font-medium text-positive">Adds up to {formatCents(total)} ✓</span>
            ) : short > 0 ? (
              <span className="text-muted-foreground">
                {formatCents(total)} of {formatCents(payment.left)} · {formatCents(short)} to go
              </span>
            ) : (
              <span className="font-medium text-destructive">{formatCents(-short)} over</span>
            )}
          </p>
          {short > 0 && (
            <label className="tap flex min-h-11 items-center gap-3">
              <input type="checkbox" className="size-5 accent-primary" checked={leaveRest} onChange={(e) => setLeaveRest(e.target.checked)} />
              <span>
                Leave the {formatCents(short)} on the payment (
                <Term name="xLeft" label={`${formatCents(short)} left`} />)
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

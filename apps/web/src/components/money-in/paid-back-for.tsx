"use client";

import { Check, Search } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useState } from "react";

import { MerchantTile } from "@/components/avatar";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { AmountInput } from "@/components/sheets/parts";
import type { Change } from "@/lib/labels/changes";
import type { Purchase } from "@/lib/labels/lists";
import type { OpenBalance } from "@/lib/labels/sheets";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { firstName } from "@/lib/tab/review";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";

import type { Sender } from "./who-is-this";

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
 *
 * Shared by the money-in card (To review) and the Link sheet (Activity);
 * each puts its own buttons around it and calls `onAsked` with what it
 * would save.
 */
export function PaidBackFor({
  payment,
  sender,
  purchases,
  balances,
  people,
  onAsked,
  onEdit,
  initial,
  inQueue,
  reviewHref,
  loading = false,
}: {
  payment: Payment;
  /** Who sent it, as "Who is this?" says (`WhoIsThis`): one of your people, someone new by name, or not said yet. */
  sender: Sender | null;
  purchases: Purchase[];
  /** Starting balances still open: the sender sees theirs first. */
  balances: OpenBalance[];
  /** Everyone of yours, to name the sender by. */
  people: { id: string; name: string }[];
  onAsked: (asked: Asked) => void;
  /** You changed something here (a tick, an amount, leaving the rest): never called for what it opened with. */
  onEdit?: () => void;
  /** Where to start: a drafted answer reopened in To review (what was picked and the amounts, leaving the rest). */
  initial?: { picked: Picked[]; leaveRest: boolean };
  /**
   * On a To review card, whose answer is a draft: a share that's only drafted can be picked, and Save saves the
   * split before the payback. Elsewhere (the Link sheet) a drafted share can't be linked: it says so, with `reviewHref`.
   */
  inQueue: boolean;
  /** Where "Open in To review" goes for the sender's drafted share of this purchase. */
  reviewHref?: (purchaseId: string, person: string) => string;
  /** Your purchases are still on their way from the server: the list says so, rather than that there are none. */
  loading?: boolean;
}) {
  const thisYear = useThisYear();
  const [q, setQ] = useState("");
  // How many of every purchase show: one scroll with the card, a page at a time (all history can be thousands).
  const [limit, setLimit] = useState(PAGE);
  // Every line picked since the list opened (a drafted answer's picks, then each tick): they stay on screen.
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set((initial?.picked ?? []).map((p) => p.id)));
  const [picked, setPicked] = useState<Picked[]>(initial?.picked ?? []);
  const [leaveRest, setLeaveRest] = useState(initial?.leaveRest ?? false);
  // The refunded purchase you tried to pick: why it can't be is worked out from who sent it now, so it never goes stale.
  const [refused, setRefused] = useState<string | null>(null);
  // Who sent it: what they owe is read for them, never for anyone else (someone new owes nothing yet).
  const person = sender && "person" in sender ? sender.person : null;
  const who = person ? (people.find((p) => p.id === person)?.name ?? "") : (sender && "name" in sender ? sender.name.trim() : "");
  const first = firstName(who || "them");
  const needle = q.trim().toLowerCase();
  const items: Item[] = [
    ...(!person
      ? []
      : balances
          .filter((b) => b.person === person)
          .map((b): Item => ({ id: `balance:${b.id}`, name: `What ${first} owed before Tab`, date: b.date, sub: "from before Tab", amount: b.open, owed: b.open, yours: 0, balanceId: b.id }))),
    ...purchases.map(
      (p): Item => ({
        id: p.id,
        name: p.name,
        date: p.date,
        sub: [p.account, p.refunded ? "has a refund" : ""].filter(Boolean).join(" · "),
        amount: p.amount,
        owed: person ? (p.owedBy[person] ?? 0) : 0,
        drafted: !!person && p.drafted.includes(person),
        yours: p.yours,
        purchase: p,
        ...(p.logoUrl ? { logoUrl: p.logoUrl } : {}),
      }),
    ),
  ];
  // What the sender owes goes first, newest first like the rest ("Sam's open shares"); then every purchase, with the filter.
  const open = person ? items.filter((i) => i.owed > 0).sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1)) : [];
  const shown = items.filter((i) => !open.includes(i) && (!needle || i.name.toLowerCase().includes(needle)));
  const byId = new Map(items.map((i) => [i.id, i]));
  // A pick that no longer fits who sent it drops out: their balance is gone, or it's a refunded purchase they owe nothing on.
  // Outside To review a share that's only drafted never fits: a pick made before you said who sent it drops out too.
  const fits = (i: Item | undefined) => !!i && !(i.purchase?.refunded && i.owed === 0) && !(i.drafted && !inQueue);
  const live = picked.filter((p) => fits(byId.get(p.id)));

  // Each pick's amount: what you typed, or what's left of the payment after the picks before it, up to what it can take.
  const amounts: (number | null)[] = [];
  let rest = payment.left;
  for (const p of live) {
    const item = byId.get(p.id);
    // What they still owe on it, when they owe something; else your part of it.
    const most = item ? (item.owed > 0 ? item.owed : item.yours) : 0;
    // Nothing left to fill it with: it waits for you to type an amount (blank, not $0.00).
    const fill = Math.max(0, Math.min(rest, most));
    const amount = p.text === null ? (fill > 0 ? fill : null) : parseCents(p.text);
    amounts.push(amount);
    rest -= amount ?? 0;
  }
  const total = amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0);
  const short = payment.left - total;

  let asked: Asked;
  const bad = live.findIndex((_, i) => amounts[i] === null || (amounts[i] ?? 0) <= 0);
  if (!sender || !who) asked = { problem: "Who is this? Pick who sent it first" };
  else if (live.length === 0) asked = { problem: `Tap what ${first} paid you back for` };
  else if (bad !== -1) asked = { problem: `Type an amount for ${byId.get(live[bad]?.id ?? "")?.name ?? "each purchase"}` };
  else if (short < 0) asked = { problem: `${formatCents(-short)} over: it can't cover more than came in` };
  else if (short > 0 && !leaveRest) asked = { problem: `${formatCents(short)} to go: change an amount, or leave it on the payment` };
  else {
    const picks = live.map((p, i) => {
      const balanceId = byId.get(p.id)?.balanceId;
      return balanceId ? { startingBalanceId: balanceId, amount: amounts[i] ?? 0 } : { rowId: p.id, amount: amounts[i] ?? 0 };
    });
    const names = live.map((p) => byId.get(p.id)?.name ?? "a purchase");
    const words = `${first} paid you back ${formatCents(total)} for ${names.length === 1 ? names[0] : `${names.length} ${live.some((p) => byId.get(p.id)?.balanceId) ? "things" : "purchases"}`}${short > 0 ? ` · ${formatCents(short)} left` : ""}`;
    asked = {
      change: { kind: "paidBackFor", paymentRowId: payment.id, from: person ? { person } : { name: who }, picks, ...(short > 0 ? { leaveRest: true } : {}) },
      words,
    };
  }
  // Told in the same commit as the change that made it, so whoever saves (Enter, the main button) has it at once.
  const key = JSON.stringify(asked);
  useLayoutEffect(() => onAsked(JSON.parse(key) as Asked), [key, onAsked]);

  const toggle = (item: Item) => {
    setRefused(null);
    // A share only drafted in To review doesn't exist yet outside it: say so, and where to finish it.
    if (item.drafted && !inQueue) return setRefused(item.id);
    // A refunded purchase's shares follow its refund: a payback can pay what they already owe on it, nothing more.
    if (!fits(item)) return setRefused(item.id);
    onEdit?.();
    setKept((k) => (k.has(item.id) ? k : new Set([...k, item.id])));
    setPicked((now) => (live.some((p) => p.id === item.id) ? now.filter((p) => p.id !== item.id) : [...now.filter((p) => p.id !== item.id), { id: item.id, text: null }]));
  };
  const refusedItem = refused === null ? undefined : byId.get(refused);
  const draftedNote = refusedItem?.drafted && !inQueue ? refusedItem : undefined;
  const note =
    !refusedItem || draftedNote || fits(refusedItem) ? "" : `${refusedItem.name} has a refund, and ${first} owes nothing on it: split it from its own screen first.`;
  // What shows: the first `limit` by position, and every line you've picked since the list opened, ticked or not
  // now. Nothing on screen ever leaves because you tapped it; Show more reveals the next PAGE still hidden.
  const visible = shown.filter((i, n) => n < limit || kept.has(i.id));
  const hidden = shown.flatMap((i, n) => (n >= limit && !kept.has(i.id) ? [n] : []));
  const more = Math.min(PAGE, hidden.length);
  const type = (id: string, text: string) => {
    onEdit?.();
    setPicked((now) => now.map((p) => (p.id === id ? { ...p, text } : p)));
  };

  /** One line: tick it to say the payment went to it, with its amount. */
  const line = (p: Item) => {
    const at = live.findIndex((x) => x.id === p.id);
    const on = at !== -1;
    const amount = on ? (amounts[at] ?? null) : null;
    return (
      <li key={p.id} data-testid="purchase" className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          onClick={() => toggle(p)}
          className="tap flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <span aria-hidden className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border", on ? "border-positive bg-positive text-white" : "bg-card")}>
            {on && <Check className="size-4" strokeWidth={3} />}
          </span>
          <MerchantTile name={p.name} logoUrl={p.logoUrl} size="sm" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{p.name}</span>
            <span className="truncate text-caption text-muted-foreground">
              {formatDay(p.date, thisYear, { weekday: true })}
              {p.sub ? ` · ${p.sub}` : ""}
              {p.owed > 0 && !p.balanceId ? ` · ${first} owes ${formatCents(p.owed)}` : ""}
            </span>
            {p.drafted && <span className="text-caption font-medium text-attention">Drafted in To review</span>}
          </span>
          {!on && <Money cents={p.owed > 0 ? p.owed : p.amount} className="text-muted-foreground tabular-nums" />}
        </button>
        {on && (
          <AmountInput
            label={`Amount for ${p.name}`}
            value={live[at]?.text ?? (amount === null ? "" : centsInput(amount))}
            invalid={amount === null || amount <= 0}
            onChange={(t) => type(p.id, t)}
          />
        )}
        {/* Said right under the line you tapped. */}
        {draftedNote?.id === p.id && (
          <p role="alert" className="basis-full text-caption font-medium text-attention">
            {first}&apos;s share of {p.name} is drafted in To review, not saved yet, so it can&apos;t be linked here.{" "}
            {reviewHref && (
              <Link href={reviewHref(p.id, person ?? "")} className="hit rounded-md font-semibold text-link underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring">
                Open in To review
              </Link>
            )}
          </p>
        )}
      </li>
    );
  };

  // The purchases come once you say who sent it: until then there's no one to have paid you back.
  if (!who) return null;

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-title font-semibold">What did {first} pay you back for?</h3>
      {open.length > 0 && (
        <section aria-labelledby="open-shares" className="flex flex-col gap-1">
          <h4 id="open-shares" className="text-caption font-semibold text-muted-foreground">
            {first}&apos;s open shares
          </h4>
          <ul aria-label={`${first}'s open shares`} data-testid="open-shares" className="-mx-1 flex flex-col divide-y px-1">
            {open.map(line)}
          </ul>
        </section>
      )}
      <section aria-labelledby="all-purchases" className="flex flex-col gap-2">
        {open.length > 0 && (
          <h4 id="all-purchases" className="text-caption font-semibold text-muted-foreground">
            All purchases
          </h4>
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
          <p className="py-6 text-center text-muted-foreground">
            {loading
              ? "Finding your purchases…"
              : items.length === 0
              ? "No purchases yet."
              : !needle
                ? "No other purchases."
                : open.some((i) => i.name.toLowerCase().includes(needle))
                  ? `Only in ${first}'s open shares, above.`
                  : `No purchase named “${q.trim()}”.`}
          </p>
        ) : (
          <ul aria-label="Purchases" data-testid="purchases" className="-mx-1 flex flex-col divide-y px-1">
            {visible.map(line)}
          </ul>
        )}
        {more > 0 && (
          <button
            type="button"
            onClick={() => setLimit((hidden[more - 1] ?? limit) + 1)}
            className="tap h-11 self-center rounded-full px-4 font-medium text-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            Show {more} more
          </button>
        )}
      </section>
      {note && (
        <p role="alert" className="text-caption font-medium text-attention">
          {note}
        </p>
      )}
      {live.length > 0 && (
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
              <input type="checkbox" className="size-5 accent-primary" checked={leaveRest} onChange={(e) => {
                  onEdit?.();
                  setLeaveRest(e.target.checked);
                }} />
              <span>
                Leave the {formatCents(short)} on the payment (<Term name="xLeft" label={`${formatCents(short)} left`} />)
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** Purchases shown at a time in the list of every purchase. */
const PAGE = 25;

/** One line of the list: a purchase, or what the sender owed before Tab. */
interface Item {
  id: string;
  name: string;
  date: string;
  sub: string;
  amount: number;
  /** Their share of it is still only drafted in To review. */
  drafted?: boolean;
  /** What the sender still owes on it (0 for anyone else, or someone new). */
  owed: number;
  yours: number;
  purchase?: Purchase;
  balanceId?: string;
  logoUrl?: string;
}

"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useState } from "react";

import { Avatar, MerchantTile } from "@/components/avatar";
import { Money } from "@/components/money";
import { AmountInput } from "@/components/sheets/parts";
import type { Change, PaidBackPick } from "@/lib/labels/changes";
import type { Purchase } from "@/lib/labels/lists";
import type { OpenBalance } from "@/lib/labels/sheets";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { firstName } from "@/lib/tab/review";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";
import { owedBeforeTab, owedBeforeTabLabel } from "@/lib/labels/words";

import { restWords } from "./rest-of-payment";
import type { Sender } from "./who-is-this";
import { formatCount } from "@/lib/counts";

/** The money that came in, as the flow needs it. */
export interface Payment {
  id: string;
  /** Who it's from, as the row reads (a Venmo row's name is already the person). */
  name: string;
  /** What's on it not linked yet, positive cents. */
  left: number;
  /** The day it came in (New York): purchases after it fold under "Later purchases". */
  date: string;
}

/** The id a pick has in the list: a purchase's row, a starting balance, or what they owed before Tab, new. */
export const pickId = (p: PaidBackPick): string => ("rowId" in p ? p.rowId : "startingBalanceId" in p ? `balance:${p.startingBalanceId}` : BEFORE_TAB);

/** The line for what they owed before Tab that isn't in Tab yet: ticking it adds it, for this payment to pay. */
const BEFORE_TAB = "before-tab";

/** A purchase you ticked, with the amount you typed (none yet: Tab fills it from what's left). */
type Picked = { id: string; text: string | null };

/**
 * What the flow would save, or what's still missing, in words; and, for the footer (`RestOfPayment`), whether
 * anything is picked and what the picks leave on the payment (`short`, cents: 0 when they add up, below 0 when over).
 */
export type Asked = ({ change: Change; words: string } | { problem: string }) & {
  picked: boolean;
  short: number;
  /** Of what's picked, how much pays what the sender already owes you (their open shares, a balance from before Tab): what Save takes off what they owe. */
  paysOwed: number;
};

/**
 * "What did Sean pay you back for?" What Sean owes first (his open shares,
 * and what he owed before Tab), then every purchase up to the day the money
 * came in, newest first, all history, with a filter by name; purchases after
 * it fold under "Later purchases" (a payback is for something already
 * bought, but a planned dinner can be paid ahead). No ranking, no guessing:
 * ordered by date only. When he has no open balance from before Tab, "What
 * Sean owed before Tab" is a line too: ticking it adds that much as owed
 * before Tab, in the same save. Tick one and the
 * whole payment goes to it (or, if less, what they owe on it, or else your
 * part of it); tick several and
 * each gets an amount you can change, and it has to add up to the payment
 * or leave the rest on it, which the footer says and asks about: left to link later, or counted as income
 * (`restIsIncome`, `RestOfPayment`). Saving is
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
  restIsIncome = false,
  initial,
  inQueue,
  reviewHref,
  loading = false,
  heading = true,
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
  /** You changed something here (a tick, an amount): never called for what it opened with. */
  onEdit?: () => void;
  /** What the rest of the payment is, when the picks leave some: chosen in the footer (`RestOfPayment`), not here (left on it, unless said). */
  restIsIncome?: boolean;
  /** Where to start: a drafted answer reopened in To review (what was picked and the amounts). */
  initial?: { picked: Picked[] };
  /**
   * On a To review card, whose answer is a draft: a share that's only drafted can be picked, and Save saves the
   * split before the payback. Elsewhere (the Link sheet) a drafted share can't be linked: it says so, with `reviewHref`.
   */
  inQueue: boolean;
  /** Where "Open in To review" goes for the sender's drafted share of this purchase. */
  reviewHref?: (purchaseId: string, person: string) => string;
  /** Your purchases are still on their way from the server: the list says so, rather than that there are none. */
  loading?: boolean;
  /** "What did Sam pay you back for?" over the list: off where the screen's own title already asks it (the Link sheet). */
  heading?: boolean;
}) {
  const thisYear = useThisYear();
  const [q, setQ] = useState("");
  // How many of every purchase show: one scroll with the card, a page at a time (all history can be thousands).
  const [limit, setLimit] = useState(PAGE);
  const [laterLimit, setLaterLimit] = useState(PAGE);
  // Purchases after the money came in, folded until you open them (a pick among them opens them: it's on screen).
  const [laterOpen, setLaterOpen] = useState(false);
  // Every line picked since the list opened (a drafted answer's picks, then each tick): they stay on screen.
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set((initial?.picked ?? []).map((p) => p.id)));
  const [picked, setPicked] = useState<Picked[]>(initial?.picked ?? []);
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
          .map((b): Item => ({ id: `balance:${b.id}`, name: owedBeforeTabLabel(first), date: b.date, sub: "from before Tab", amount: b.open, owed: b.open, yours: 0, balanceId: b.id }))),
    // Nothing open from before Tab: owing it can be said here, for this payment to pay (someone new too).
    ...(who && !balances.some((b) => b.person === person && b.open > 0)
      ? [{ id: BEFORE_TAB, name: owedBeforeTabLabel(first), date: "", sub: `Adds it to ${first}'s page`, amount: 0, owed: 0, yours: 0, newBalance: true } satisfies Item]
      : []),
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
  const beforeTab = items.filter((i) => i.newBalance);
  const matches = (i: Item) => !needle || i.name.toLowerCase().includes(needle);
  // Every other purchase, split at the day the money came in: up to it, then later ones, folded.
  const others = items.filter((i) => !open.includes(i) && !i.newBalance && matches(i));
  const shown = others.filter((i) => i.date <= payment.date);
  const later = others.filter((i) => i.date > payment.date);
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
    // What they still owe on it, when they owe something; else your part of it (what they owed before Tab: any amount).
    const most = item ? (item.newBalance ? rest : item.owed > 0 ? item.owed : item.yours) : 0;
    // Nothing left to fill it with: it waits for you to type an amount (blank, not $0.00).
    const fill = Math.max(0, Math.min(rest, most));
    const amount = p.text === null ? (fill > 0 ? fill : null) : parseCents(p.text);
    amounts.push(amount);
    rest -= amount ?? 0;
  }
  const total = amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0);
  const short = payment.left - total;

  // More on one pick than the write path takes, by its rules (`paidBackFor`): on a purchase, what they owe on it plus your
  // own part, or on one with a refund only what they owe (a bigger share is set on its own screen); on a balance from
  // before Tab, what's open on it. Said here, by the button, before Save, never as a refusal after it.
  const tooMuch = live.reduce<string | null>((said, p, i) => {
    const item = byId.get(p.id);
    if (said || !item || item.newBalance) return said;
    const refunded = !item.balanceId && !!item.purchase?.refunded;
    const most = item.balanceId || refunded ? item.owed : item.owed + item.yours;
    const over = (amounts[i] ?? 0) - most;
    if (over <= 0) return null;
    if (item.balanceId) return `That's ${formatCents(over)} more than ${owedBeforeTab(first)}`;
    if (refunded) return `That's ${formatCents(over)} more than ${first} owes on ${item.name}: it has a refund, so a bigger share is set on its own screen`;
    return `That's ${formatCents(over)} more than your part of ${item.name}`;
  }, null);
  let answer: { change: Change; words: string } | { problem: string };
  const bad = live.findIndex((_, i) => amounts[i] === null || (amounts[i] ?? 0) <= 0);
  if (!sender || !who) answer = { problem: "Who is this? Pick who sent it first" };
  else if (live.length === 0) answer = { problem: `Tap what ${first} paid you back for` };
  else if (bad !== -1) answer = { problem: `Type an amount for ${byId.get(live[bad]?.id ?? "")?.name ?? "each purchase"}` };
  else if (short < 0) answer = { problem: `${formatCents(-short)} over: it can't cover more than came in` };
  else if (tooMuch) answer = { problem: tooMuch };
  else {
    const picks = live.map((p, i): PaidBackPick => {
      const item = byId.get(p.id);
      const amount = amounts[i] ?? 0;
      return item?.newBalance ? { beforeTab: true, amount } : item?.balanceId ? { startingBalanceId: item.balanceId, amount } : { rowId: p.id, amount };
    });
    // What they owed before Tab reads as part of the sentence: "for what Sean owed before Tab".
    const names = live.map((p) => {
      const item = byId.get(p.id);
      return item?.balanceId || item?.newBalance ? owedBeforeTab(first) : (item?.name ?? "a purchase");
    });
    const words = `${first} paid you back ${formatCents(total)} for ${names.length === 1 ? names[0] : `${formatCount(names.length)} ${live.some((p) => byId.get(p.id)?.balanceId || byId.get(p.id)?.newBalance) ? "things" : "purchases"}`}${short > 0 ? ` · ${restWords(short, restIsIncome)}` : ""}`;
    answer = {
      change: { kind: "paidBackFor", paymentRowId: payment.id, from: person ? { person } : { name: who }, picks, ...(short > 0 ? { leaveRest: true, restIsIncome } : {}) },
      words,
    };
  }
  const asked: Asked = {
    ...answer,
    picked: live.length > 0,
    short,
    paysOwed: owedPaid(live.map((p, i) => ({ amount: amounts[i] ?? 0, item: byId.get(p.id) }))),
  };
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
  // What shows, in each list: the first `limit` by position, and every line you've picked since the list opened,
  // ticked or not now. Nothing on screen ever leaves because you tapped it; Show more reveals the next PAGE still hidden.
  const page = paged(shown, limit, kept);
  const laterPage = paged(later, laterLimit, kept);
  // A pick among the later purchases keeps them open: nothing you ticked is ever folded away.
  const laterShown = laterOpen || later.some((i) => kept.has(i.id));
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
          {/* What they owed before Tab is theirs, not a merchant's: their face, not a tile drawn from "What". */}
          {p.balanceId || p.newBalance ? <Avatar name={who} size="sm" /> : <MerchantTile name={p.name} logoUrl={p.logoUrl} size="sm" />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{p.name}</span>
            <span className="truncate text-caption text-muted-foreground">
              {[p.date ? formatDay(p.date, thisYear, { weekday: true }) : "", p.sub].filter(Boolean).join(" · ")}
              {p.owed > 0 && !p.balanceId ? ` · ${first} owes ${formatCents(p.owed)}` : ""}
            </span>
            {p.drafted && <span className="text-caption font-medium text-attention">Drafted in To review</span>}
            {on && amount !== null && amount > 0 && p.owed > 0 && (
              <span data-testid="pays" className="text-caption font-medium text-positive">
                {amount >= p.owed ? "Pays it off" : `Pays ${formatCents(amount)} of ${formatCents(p.owed)}`}
              </span>
            )}
          </span>
          {!on && !p.newBalance && <Money cents={p.owed > 0 ? p.owed : p.amount} className="text-muted-foreground tabular-nums" />}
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
      {heading && <h3 className="text-title font-semibold">What did {first} pay you back for?</h3>}
      {open.length > 0 && (
        <section aria-labelledby="open-shares" className="flex flex-col gap-1">
          <h4 id="open-shares" className="text-caption font-semibold text-muted-foreground">
            Something {first} already owes you for
          </h4>
          <ul aria-label={`${first}'s open shares`} data-testid="open-shares" className="-mx-1 flex flex-col divide-y px-1">
            {open.map(line)}
          </ul>
        </section>
      )}
      {beforeTab.length > 0 && (
        <ul aria-label="From before Tab" data-testid="before-tab" className="-mx-1 flex flex-col divide-y px-1">
          {beforeTab.map(line)}
        </ul>
      )}
      <section aria-labelledby="all-purchases" className="flex flex-col gap-2">
        <h4 id="all-purchases" className="text-caption font-semibold text-muted-foreground">
          {open.length > 0 ? "Or something" : "Something"} {first} wasn&apos;t on yet
        </h4>
        <p className="text-caption text-muted-foreground">
          Picking one adds {first} to it for that much and marks it paid back: what {first} owes stays the same. Purchases up to{" "}
          {formatDay(payment.date, thisYear)}, newest first.
        </p>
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
              : purchases.length === 0
                ? "No purchases yet."
                : later.length > 0
                  ? "None up to this day: see Later purchases, below."
                  : !needle
                    ? "No other purchases."
                    : open.some((i) => i.name.toLowerCase().includes(needle))
                      ? `Only in ${first}'s open shares, above.`
                      : `No purchase named “${q.trim()}”.`}
          </p>
        ) : (
          <ul aria-label="Purchases" data-testid="purchases" className="-mx-1 flex flex-col divide-y px-1">
            {page.visible.map(line)}
          </ul>
        )}
        <ShowMore page={page} onMore={setLimit} />
      </section>
      {later.length > 0 && (
        <section aria-label="Later purchases" data-testid="later-purchases" className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={laterShown}
            onClick={() => setLaterOpen((o) => !o || later.some((i) => kept.has(i.id)))}
            className="tap flex min-h-11 items-center justify-between gap-3 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">Later purchases · {formatCount(later.length)}</span>
              <span className="text-caption text-muted-foreground">After the money came in on {formatDay(payment.date, thisYear)}</span>
            </span>
            <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out", laterShown && "rotate-180")} />
          </button>
          {laterShown && (
            <>
              <ul aria-label="Later purchases" className="-mx-1 flex flex-col divide-y px-1">
                {laterPage.visible.map(line)}
              </ul>
              <ShowMore page={laterPage} onMore={setLaterLimit} />
            </>
          )}
        </section>
      )}
      {note && (
        <p role="alert" className="text-caption font-medium text-attention">
          {note}
        </p>
      )}
    </div>
  );
}

/**
 * Of what's picked, how much pays what the sender already owes you, so what Save takes off what they owe
 * (`personCard`'s owesYou): on a purchase, only what they still owe on it (the rest grows their share by as much as
 * it pays, `paidBackFor`); a balance from before Tab, all of it (up to what's open, which the pick can't pass); what
 * they owed before Tab that's new here, nothing (it's added and paid in the same save).
 */
export function owedPaid(picks: readonly { amount: number; item: Pick<Item, "owed" | "balanceId" | "newBalance"> | undefined }[]): number {
  return picks.reduce((sum, { amount, item }) => {
    const paid = Math.max(0, amount);
    return sum + (!item || item.newBalance ? 0 : item.balanceId ? paid : Math.min(paid, item.owed));
  }, 0);
}

/** Purchases shown at a time in the list of every purchase. */
const PAGE = 25;

/** A list a page at a time: the first `limit` by position, and every line picked since it opened (they never leave). */
interface Page {
  visible: Item[];
  /** Positions of the lines still hidden, in order. */
  hidden: number[];
  limit: number;
}
function paged(list: Item[], limit: number, kept: ReadonlySet<string>): Page {
  return {
    visible: list.filter((i, n) => n < limit || kept.has(i.id)),
    hidden: list.flatMap((i, n) => (n >= limit && !kept.has(i.id) ? [n] : [])),
    limit,
  };
}

/** "Show 25 more": reveals the next page still hidden, and says exactly how many. */
function ShowMore({ page, onMore }: { page: Page; onMore: (limit: number) => void }) {
  const more = Math.min(PAGE, page.hidden.length);
  if (more === 0) return null;
  return (
    <button
      type="button"
      onClick={() => onMore((page.hidden[more - 1] ?? page.limit) + 1)}
      className="tap h-11 self-center rounded-full px-4 font-medium text-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      Show {formatCount(more)} more
    </button>
  );
}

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
  /** What they owed before Tab, not in Tab yet: ticking it adds it (any amount, what's left by default). */
  newBalance?: boolean;
}

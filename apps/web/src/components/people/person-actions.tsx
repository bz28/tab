"use client";

import { Check, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createContext, useContext, useMemo, useState } from "react";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { inputClass, Sheet } from "@/components/sheet";
import { AmountInput, Segments } from "@/components/sheets/parts";
import { useSave } from "@/components/sheets/use-change";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import { onlyDrafted } from "@/lib/labels/lists";
import { openShares, type MoneyIn, type OpenShare } from "@/lib/labels/sheets";
import type { CashPayment } from "@/lib/labels/state";
import { linkedWords, OWED_BEFORE_TAB, owedBeforeTabLabel, PAID_WAYS, paidHow, paidHowWords, paidWay, sentence, type PaidWay } from "@/lib/labels/words";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { draftCardFor, plannedState } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { RowNotice } from "@/components/activity/row-sections";
import { usePassingNotice } from "@/components/people/passing-notice";
import { Unlink, type SaveUnlink } from "@/components/links/unlink";
import { cn } from "@/lib/utils";

/** What a person's page knows that its buttons need. */
export interface PersonFacts {
  person: string;
  name: string;
  /** What they owe you today, positive cents (0 or less: nothing to pay back). */
  owesYou: number;
  open: OpenShare[];
  moneyIn: MoneyIn[];
  removable: boolean;
  /** Today, in New York: the day a payment is dated unless you change it. */
  today: string;
  /** The day a debt from before Tab is dated: your start date (or today, before you connect anything). */
  beforeTab: string;
  /** Their Venmo username, when you saved one. */
  venmoHandle: string | null;
  /** Names they go by on payments, which match them by themselves. */
  goesBy: string[];
}

type Editing = (CashPayment & { amount: number; shares: OpenShare["share"][] }) | null;
type Opened = "paid" | "before" | "rename" | "venmo" | "remove";
interface Actions {
  edit: (payment: NonNullable<Editing>) => void;
  open: (what: Opened) => void;
  busy: boolean;
  removable: boolean;
  venmoHandle: string | null;
  goesBy: string[];
  /** Stop matching a name to them (with Undo). */
  forget: (name: string) => void;
  /** Unlink in the history below, through the page's one save and its one notice. */
  unlink: SaveUnlink;
}
const ActionsContext = createContext<Actions | null>(null);

/**
 * A person's buttons: Paid me back (link a transaction, or another way:
 * cash, Zelle or in your words), Add what they owed before Tab, Rename, their Venmo username, and
 * Remove (only for someone nothing in Tab mentions). Every one is one change
 * through the write path, says what it did, and has Undo. Wraps the page so a
 * payment in the history below can open its own edit. `opened`: a sheet open
 * on arrival (Home's line for Venmo usernames to add opens the Venmo one).
 */
export function PersonActions({ facts, opened = null, children }: { facts: PersonFacts; opened?: Opened | null; children: React.ReactNode }) {
  const router = useRouter();
  const { busy, notice, save, undo } = useSave();
  const shown = usePassingNotice(notice, busy);
  const [open, setOpen] = useState<Opened | null>(opened);
  const [editing, setEditing] = useState<Editing>(null);
  // Why a save in an open sheet was refused, shown in the sheet itself (the page's notice is behind it).
  const [refused, setRefused] = useState("");
  const first = facts.name.split(" ")[0] ?? facts.name;
  const close = () => {
    setOpen(null);
    setEditing(null);
    setRefused("");
  };
  /** Saves; the sheet closes once it's saved, and stays open with the reason when it isn't. */
  const run = async (change: Change, words: string, then?: (entryId: string | null) => void) => {
    setRefused("");
    // Why it couldn't shows here in the sheet, once.
    const result = await save(change, words, { errorHere: true });
    if (result.ok) {
      close();
      then?.(result.entry?.id ?? null);
    } else setRefused(result.error);
    return result;
  };
  const why = refused ? (
    <p role="alert" data-testid="sheet-problem" className="text-caption font-medium text-destructive">
      {refused}
    </p>
  ) : null;

  return (
    <ActionsContext.Provider
      value={{
        edit: (payment) => {
          setEditing(payment);
          setOpen("paid");
        },
        open: setOpen,
        busy,
        removable: facts.removable,
        venmoHandle: facts.venmoHandle,
        goesBy: facts.goesBy,
        forget: (name) => void save({ kind: "forgetName", name }, `Payments from ${name} no longer match ${first}`),
        unlink: save,
      }}
    >
      {children}
      {/* The page's one notice, for every change on it (its buttons, a payment's Edit, Unlink far down the history): above
          the tab bar, where it's seen wherever you are on the page, as on a row's screen. */}
      <RowNotice notice={shown} onUndo={(id) => void undo(id)} />

      <Sheet open={open === "paid"} onOpenChange={(o) => !o && close()} title={editing ? "Change this payment" : `${first} paid you back`}>
        <PaidMeBack key={editing?.id ?? "new"} facts={facts} editing={editing} busy={busy} run={run} />
        {why}
      </Sheet>
      <Sheet
        open={open === "before"}
        onOpenChange={(o) => !o && close()}
        title={owedBeforeTabLabel(first)}
        description={
          <>
            A debt from <Term name="beforeTab" label="before Tab" />, your first day here. Their paybacks can pay it off like any share.
          </>
        }
      >
        <OwedBefore facts={facts} busy={busy} run={run} />
        {why}
      </Sheet>
      <Sheet open={open === "rename"} onOpenChange={(o) => !o && close()} title={`Rename ${first}`}>
        <Rename facts={facts} busy={busy} run={run} />
        {why}
      </Sheet>
      <Sheet
        open={open === "venmo"}
        onOpenChange={(o) => !o && close()}
        title={`${first}'s Venmo username`}
        description={`So Remind on Home can open a Venmo request to ${first}, filled in for you to check and send. Tab never sends it.`}
      >
        <VenmoUsername facts={facts} busy={busy} run={run} done={close} />
        {why}
      </Sheet>
      <Sheet
        open={open === "remove"}
        onOpenChange={(o) => !o && close()}
        title={`Remove ${facts.name}?`}
        description="Nothing in Tab mentions them, so no history is lost. Undo brings them back."
      >
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() =>
            void run({ kind: "deletePerson", id: facts.person }, `Removed ${facts.name}`, (entryId) =>
              // Their page is gone: People says so, with Undo.
              router.push(`/people?${new URLSearchParams({ removed: facts.name, ...(entryId ? { undo: entryId } : {}) }).toString()}`),
            )
          }
        >
          Remove {first}
        </Button>
        {why}
      </Sheet>
    </ActionsContext.Provider>
  );
}

/** The buttons, where the page puts them (under the person's card); what each did shows in the page's one notice (`PersonActions`). */
export function PersonButtons() {
  const actions = useContext(ActionsContext);
  if (!actions) return null;
  const { open, busy, removable, venmoHandle } = actions;
  return (
    <div className="flex flex-col gap-3">
      <Button size="lg" className="w-full" onClick={() => open("paid")} disabled={busy}>
        Paid me back
      </Button>
      <div className="flex flex-wrap justify-center gap-x-1">
        <Button variant="ghost" size="sm" className="text-link" onClick={() => open("before")} disabled={busy}>
          Add {OWED_BEFORE_TAB}
        </Button>
        <Button variant="ghost" size="sm" className="text-link" onClick={() => open("rename")} disabled={busy}>
          Rename
        </Button>
        <Button variant="ghost" size="sm" className="text-link" onClick={() => open("venmo")} disabled={busy} data-testid="venmo-username">
          {venmoHandle ? `Venmo @${venmoHandle}` : "Add Venmo username"}
        </Button>
        {removable && (
          <Button variant="ghost" size="sm" className="text-link" onClick={() => open("remove")} disabled={busy}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The names someone goes by on payments ("Sam P" on Venmo), each remembered when you said who sent a payment from
 * it, so the next one from that name is theirs by itself. Remove stops that (the payments already linked stay).
 */
export function GoesBy({ first }: { first: string }) {
  const actions = useContext(ActionsContext);
  if (!actions || actions.goesBy.length === 0) return null;
  return (
    <section aria-labelledby="goes-by" className="flex flex-col gap-1">
      <h2 id="goes-by" className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">
        Payments from these names are {first}
      </h2>
      <ul className="divide-y border-y">
        {actions.goesBy.map((name) => (
          <li key={name} data-testid="goes-by" className="flex min-h-12 items-center gap-3 py-1">
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <Button variant="ghost" size="sm" className="text-link" onClick={() => actions.forget(name)} disabled={actions.busy} aria-label={`Remove ${name}`}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A share only drafted in To review can't be paid here yet: says so, and opens the card whose draft makes it.
 * `alert` when it answers a tap; a plain line when it's explaining the list.
 */
function DraftedNote({ first, share, alert = false }: { first: string; share: OpenShare | undefined; alert?: boolean }) {
  const tab = useTabView();
  if (!share) return null;
  const ref = "rowId" in share.share ? share.share : null;
  return (
    <p role={alert ? "alert" : undefined} className={cn("text-caption", alert ? "font-medium text-attention" : "text-muted-foreground")}>
      {first}&apos;s share of {share.what} is drafted in To review, not saved yet, so nothing can pay it here.{" "}
      {ref && (
        <Link
          href={`/review?row=${encodeURIComponent(draftCardFor(tab, ref))}`}
          className="hit rounded-md font-semibold text-link underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          Open in To review
        </Link>
      )}
    </p>
  );
}

/** Unlink on a payment's line in the person's history (`Unlink`: it asks first when the payment made the share). */
export function PersonUnlink(props: Omit<React.ComponentProps<typeof Unlink>, "save" | "busy">) {
  const actions = useContext(ActionsContext);
  if (!actions) return null;
  return <Unlink {...props} save={actions.unlink} busy={actions.busy} />;
}

/** "Edit" on a payment in the person's history: opens it in Paid me back. */
export function EditPayment({ payment }: { payment: NonNullable<Editing> }) {
  const actions = useContext(ActionsContext);
  return (
    <Button variant="ghost" size="sm" className="text-link" onClick={() => actions?.edit(payment)}>
      Edit
    </Button>
  );
}

type Run = (change: Change, words: string, then?: (entryId: string | null) => void) => Promise<unknown>;

/**
 * Link a transaction, or Another way (off your accounts): exactly these two. Another way asks How (Cash, Zelle, or
 * Other in your words), starts at what they owe you now (or what the shares you tick have open), and covers their
 * oldest open shares first.
 */
function PaidMeBack({ facts, editing, busy, run }: { facts: PersonFacts; editing: Editing; busy: boolean; run: Run }) {
  const thisYear = useThisYear();
  const first = facts.name.split(" ")[0] ?? facts.name;
  const [way, setWay] = useState<"link" | "another">(editing ? "another" : "link");
  const [q, setQ] = useState("");
  const stored = editing ? paidWay(editing.how) : { way: "Cash" as PaidWay, words: "" };
  // The amount you typed; untouched (null), it's what the payment would cover: what the ticked shares have open, or all they owe now.
  const [typed, setTyped] = useState<string | null>(editing ? centsInput(editing.amount) : null);
  const [date, setDate] = useState(editing?.date ?? facts.today);
  const [how, setHow] = useState<PaidWay>(stored.way);
  const [words, setWords] = useState(stored.words);
  const [note, setNote] = useState(editing?.note ?? "");
  // Shares you picked, in the order picked; none: oldest first.
  const [picked, setPicked] = useState<OpenShare["share"][]>(editing?.shares ?? []);
  const [problem, setProblem] = useState("");
  const keyOf = (s: OpenShare["share"]) => JSON.stringify(s);
  // Their open shares with To review's drafts on top: a split drafted there shows, marked, but nothing pays it until
  // it's saved (a payment here would link to a share that doesn't exist yet).
  const tab = useTabView();
  // Only shares that aren't saved at all are drafted (`onlyDrafted`); a saved one shows as saved, payable as saved.
  const drafted = useMemo(
    () => (openShares(plannedState(tab)).find((p) => p.person === facts.person)?.shares ?? []).filter((s) => onlyDrafted(tab.state, s.share)),
    [tab, facts.person],
  );
  const theirs = [...facts.open, ...drafted].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  // The drafted share you tapped in Another way: why it can't be ticked (cleared by any other tap, or another way).
  const [blocked, setBlocked] = useState<OpenShare | null>(null);
  // An edit can also cover the shares it already covers.
  const coverable = [
    ...facts.open,
    ...drafted.filter((d) => !facts.open.some((o) => keyOf(o.share) === keyOf(d.share))),
    ...(editing?.shares ?? [])
      .filter((s) => !facts.open.some((o) => keyOf(o.share) === keyOf(s)))
      .map((share) => ({
        share,
        what: "Covered by this payment",
        date: "",
        open: 0,
        person: facts.person,
        name: facts.name,
      })),
  ];

  const needle = q.trim().toLowerCase();
  const rows = facts.moneyIn.filter((m) => !needle || m.name.toLowerCase().includes(needle) || m.account.toLowerCase().includes(needle));

  // Until you type one, the amount is what this payment would cover: the open amounts of the shares you ticked, in
  // whole cents, or everything they owe you now (nothing owed: empty, for you to type).
  const covers = picked.length ? picked.reduce((sum, p) => sum + (coverable.find((c) => keyOf(c.share) === keyOf(p))?.open ?? 0), 0) : facts.owesYou;
  const amount = typed ?? (covers > 0 ? centsInput(covers) : "");

  const record = () => {
    const cents = parseCents(amount);
    if (cents === null || cents <= 0) return setProblem("Type how much they paid you");
    if (how === "Other" && !words.trim()) return setProblem("Say how they paid you");
    const stored = paidHow(how, words);
    void run(
      {
        kind: "paidAnotherWay",
        ...(editing ? { id: editing.id } : {}),
        person: facts.person,
        amount: cents,
        date,
        how: stored,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(picked.length ? { shares: picked } : {}),
      },
      `${paidHowWords(stored)} · ${formatCents(cents)}`,
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {!editing && (
        <Segments
          label="How they paid you back"
          value={way}
          onChange={(w) => {
            setWay(w);
            setProblem("");
            setBlocked(null);
          }}
          options={[
            { value: "link", label: "Link a transaction" },
            { value: "another", label: "Another way" },
          ]}
        />
      )}
      {way === "link" && theirs.length > 0 && (
        <section aria-labelledby="their-open-shares" className="flex flex-col gap-1">
          <h3 id="their-open-shares" className="text-caption font-semibold text-muted-foreground">
            {first}&apos;s open shares
          </h3>
          <ul data-testid="their-open-shares" className="flex flex-col divide-y">
            {theirs.map((s) => {
              const isDrafted = drafted.some((d) => keyOf(d.share) === keyOf(s.share));
              return (
                <li key={keyOf(s.share)} data-testid="their-open-share" className="flex min-h-11 items-center gap-3 py-1.5">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{s.what}</span>
                    <span className="text-caption text-muted-foreground">
                      {s.date ? formatDay(s.date, thisYear, { weekday: true }) : ""}
                      {isDrafted && (
                        <>
                          {" · "}
                          <span className="font-medium text-attention">Drafted in To review</span>
                        </>
                      )}
                    </span>
                  </span>
                  <Money cents={s.open} className="tabular-nums text-muted-foreground" />
                </li>
              );
            })}
          </ul>
          {drafted.map((d) => (
            <DraftedNote key={keyOf(d.share)} first={first} share={d} />
          ))}
        </section>
      )}
      {way === "link" ? (
        facts.owesYou <= 0 ? (
          <p className="text-muted-foreground">
            {first} owes you nothing right now, so there&apos;s nothing to link a payment to. Add {OWED_BEFORE_TAB} first.
          </p>
        ) : (
          <>
            <p className="text-caption text-muted-foreground">Pick the money that came in. It pays {first}&apos;s oldest shares first.</p>
            <label className="tap flex h-11 items-center gap-2 rounded-lg border border-input bg-card px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-ring">
              <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <input
                type="search"
                aria-label="Find a payment"
                placeholder="Find a payment"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
              />
            </label>
            {rows.length === 0 ? (
              <p className="py-4 text-center text-muted-foreground">{facts.moneyIn.length === 0 ? "No money in to link." : `Nothing named “${q.trim()}”.`}</p>
            ) : (
              // Theirs first (their own name, a name they go by, or already linked to them), then every other payment,
              // then money you said is Income (paychecks, interest), last: one scroll, in date order within each, nothing ranked.
              <div className="-mx-1 flex max-h-[24rem] flex-col gap-3 overflow-y-auto overscroll-contain px-1">
                {[
                  { key: "theirs", title: `${first}'s payments`, list: rows.filter((m) => m.theirs) },
                  { key: "other", title: rows.some((m) => m.theirs) ? "Other money in" : null, list: rows.filter((m) => !m.theirs && !m.income) },
                  { key: "income", title: rows.some((m) => !m.income) ? "Income" : null, list: rows.filter((m) => !m.theirs && m.income) },
                ]
                  .filter((g) => g.list.length > 0)
                  .map((g) => (
                    <section key={g.key} aria-label={g.title ?? "Money in"} data-testid={`money-in-${g.key}`} className="flex flex-col">
                      {g.title && <h3 className="pt-1 text-caption font-semibold text-muted-foreground">{g.title}</h3>}
                      <ul aria-label={g.title ?? "Money in"} className="flex flex-col divide-y">
                        {g.list.map((m) => (
                          <li key={m.id}>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  {
                                    kind: "linkToPerson",
                                    paymentRowId: m.id,
                                    person: facts.person,
                                  },
                                  // What it links: what's left on it, up to what their open shares have open (`linkToPerson`).
                                  linkedWords(Math.min(m.left, facts.open.reduce((sum, o) => sum + o.open, 0)), first),
                                )
                              }
                              className="tap flex min-h-14 w-full items-center gap-3 rounded-lg py-2 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
                            >
                              <span className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate font-medium">{m.name}</span>
                                <span className="truncate text-caption text-muted-foreground">
                                  {formatDay(m.date, thisYear, { weekday: true })} · {m.account}
                                  {m.left < m.amount ? ` · ${formatCents(m.left)} left` : ""}
                                </span>
                              </span>
                              <Money cents={m.left} className="text-positive tabular-nums" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
              </div>
            )}
          </>
        )
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            record();
          }}
        >
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1.5 text-caption text-muted-foreground">
              Amount
              <AmountInput label="Amount" value={amount} onChange={setTyped} />
            </label>
            <label className="flex flex-1 flex-col gap-1.5 text-caption text-muted-foreground">
              Date
              <input
                type="date"
                aria-label="Date"
                value={date}
                max={facts.today}
                onChange={(e) => setDate(e.target.value)}
                className={cn(inputClass, "text-foreground")}
              />
            </label>
          </div>
          <div className="flex flex-col gap-1.5">
            <span aria-hidden className="text-caption text-muted-foreground">
              How
            </span>
            <Segments
              label="How they paid"
              value={how}
              onChange={(h) => {
                setHow(h);
                setProblem("");
              }}
              options={PAID_WAYS.map((w) => ({ value: w, label: w }))}
            />
          </div>
          {how === "Other" && (
            <label className="flex flex-col gap-1.5 text-caption text-muted-foreground">
              In your words
              <input
                aria-label="How they paid, in your words"
                value={words}
                maxLength={40}
                placeholder="Apple Cash, a check…"
                onChange={(e) => setWords(e.target.value)}
                className={cn(inputClass, "text-foreground")}
              />
            </label>
          )}
          {how === "Zelle" && (
            <p className="text-caption text-muted-foreground">A Zelle into an account you connected shows up by itself: link that instead.</p>
          )}
          <label className="flex flex-col gap-1.5 text-caption text-muted-foreground">
            Note (optional)
            <input aria-label="Note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={cn(inputClass, "text-foreground")} />
          </label>
          {coverable.length > 0 && (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-caption text-muted-foreground">
                {picked.length ? "Covers what you ticked, in order" : "Covers their oldest shares first, or tick which"}
              </legend>
              <ul className="flex max-h-[14rem] flex-col divide-y overflow-y-auto">
                {coverable.map((s) => {
                  const on = picked.some((p) => keyOf(p) === keyOf(s.share));
                  const isDrafted = drafted.some((d) => keyOf(d.share) === keyOf(s.share));
                  return (
                    <li key={keyOf(s.share)}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => {
                          setBlocked(isDrafted && !on ? s : null);
                          if (!isDrafted || on) setPicked((now) => (on ? now.filter((p) => keyOf(p) !== keyOf(s.share)) : [...now, s.share]));
                        }}
                        className="tap flex min-h-12 w-full items-center gap-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "flex size-6 shrink-0 items-center justify-center rounded-md border",
                            on ? "border-positive bg-positive text-white" : "bg-card",
                          )}
                        >
                          {on && <Check className="size-4" strokeWidth={3} />}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate">{s.what}</span>
                          {s.date && <span className="text-caption text-muted-foreground">{formatDay(s.date, thisYear, { weekday: true })}</span>}
                          {isDrafted && <span className="text-caption font-medium text-attention">Drafted in To review</span>}
                        </span>
                        {s.open > 0 && <Money cents={s.open} className="tabular-nums text-muted-foreground" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {blocked && <DraftedNote first={first} share={blocked} alert />}
            </fieldset>
          )}
          {problem && (
            <p role="alert" className="text-caption font-medium text-destructive">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} className="flex-1">
              {editing ? "Save" : how === "Cash" ? "Record cash" : how === "Zelle" ? "Record Zelle" : "Record it"}
            </Button>
            {editing && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void run({ kind: "removeCashPayment", id: editing.id }, "Payment removed")}
              >
                Remove payment
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

function OwedBefore({ facts, busy, run }: { facts: PersonFacts; busy: boolean; run: Run }) {
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState("");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const cents = parseCents(amount);
        if (cents === null || cents <= 0) return setProblem("Type what they owed you");
        void run(
          {
            kind: "setStartingBalance",
            person: facts.person,
            amount: cents,
            date: facts.beforeTab,
          },
          `${facts.name} owed ${formatCents(cents)} before Tab`,
        );
      }}
    >
      <label className="flex items-center justify-between gap-3">
        They owed you
        <AmountInput label={sentence(OWED_BEFORE_TAB)} value={amount} onChange={setAmount} />
      </label>
      {problem && (
        <p role="alert" className="text-caption font-medium text-destructive">
          {problem}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        Add it
      </Button>
    </form>
  );
}

function Rename({ facts, busy, run }: { facts: PersonFacts; busy: boolean; run: Run }) {
  const [name, setName] = useState(facts.name);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run({ kind: "renamePerson", id: facts.person, name }, `Renamed ${facts.name} to ${name.trim()}`);
      }}
    >
      <input aria-label="Name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className={cn(inputClass, "text-foreground")} />
      <Button type="submit" disabled={busy}>
        Save
      </Button>
    </form>
  );
}

/** Their Venmo username: typed with or without the @; empty and saved clears it. The write path checks it (`venmoUsername`). */
function VenmoUsername({ facts, busy, run, done }: { facts: PersonFacts; busy: boolean; run: Run; done: () => void }) {
  const [handle, setHandle] = useState(facts.venmoHandle ?? "");
  const first = facts.name.split(" ")[0] ?? facts.name;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const typed = handle.trim().replace(/^@/, "");
        // Nothing changed: nothing to save, or to undo.
        if (typed === (facts.venmoHandle ?? "")) return done();
        void run(
          { kind: "setVenmoHandle", id: facts.person, handle: typed },
          typed ? `Saved ${first}'s Venmo username, @${typed}` : `Removed ${first}'s Venmo username`,
        );
      }}
    >
      <label className="flex flex-col gap-1.5 text-caption text-muted-foreground">
        Venmo username
        <span className="tap flex h-11 items-center gap-1 rounded-lg border border-input bg-card px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-ring">
          <span aria-hidden className="text-muted-foreground">@</span>
          <input
            aria-label="Venmo username"
            value={handle}
            maxLength={31}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            // Their own name as a username shows the shape ("jordan-lee"), never someone else's.
            placeholder={facts.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}
            onChange={(e) => setHandle(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground md:text-body"
          />
        </span>
      </label>
      <Button type="submit" disabled={busy}>
        Save
      </Button>
    </form>
  );
}

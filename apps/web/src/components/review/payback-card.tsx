"use client";

import { fillShares, ME, NEW_YORK, sameRef, senderMatch, suggestPayback, type PersonId, type ShareRef } from "@tab/ledger";
import { Check } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useKeys, useNow } from "@/lib/use-now";

import { Avatar } from "@/components/avatar";
import { PaidBackFor, pickId, type Asked } from "@/components/money-in/paid-back-for";
import { RestOfPayment } from "@/components/money-in/rest-of-payment";
import { WhoIsThis, type Sender } from "@/components/money-in/who-is-this";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { RefundList } from "@/components/sheets/refund-sheet";
import { onlyDrafted, plannedCharges, plannedPurchases, refundChoicesFrom } from "@/lib/labels/lists";
import { openBalances, purchaseWords } from "@/lib/labels/sheets";
import { OWED_BEFORE_TAB, owedBeforeTabLabel, sentence } from "@/lib/labels/words";
import type { Change } from "@/lib/labels/changes";
import type { TabState } from "@/lib/labels/state";
import { centsInput, formatCents } from "@/lib/money";
import { back, firstView, go, knownSender, mainAnswer, namable, onScreen, type MoneyInView, type MoneyInViews, type ViewAnswer } from "@/lib/tab/money-in-views";
import { draftedRows, firstName } from "@/lib/tab/review";
import { useFaceOrder } from "@/lib/tab/faces";
import { useMoneyIn, useTabView } from "@/lib/tab/store";
import { rowDate, shortAccountLabel, type RowView } from "@/lib/tab/views";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";

import { Card, CardHead, enterSaves, KeyHints, MainButton, plainKey, SideButton, type CardProps } from "./parts";

const key = (share: ShareRef) => ("rowId" in share ? `${share.rowId}:${share.person}` : `balance:${share.startingBalanceId}`);

/**
 * A money-in card. When the sender (matched by their exact name; Venmo names
 * who paid) owes you something: "Is Alex paying you back?", their open
 * shares newest first, none ticked: you tick what it paid back, and see
 * what's left over. No one said yet: "What's this $500.00?", with Income or a
 * gift as the main button and "Who is this?" for someone paying you back.
 * Otherwise, or when you say it's something else: "What did Sean pay you
 * back for?", a plain list of your purchases (`PaidBackFor`). Not a
 * payback, Transfer and Refund are always one tap away. A button drafts the
 * answer (it counts nowhere until you confirm); a card with a draft opens on it.
 *
 * Its three views (open shares, paid back for, refund) are one explicit state
 * (`money-in-views.ts`): which shows, and where Back goes. Each view keeps its
 * own answer in its own state and stays mounted, hidden when not shown, so
 * moving between them loses nothing; Enter and the main button take only the
 * answer of the view on screen.
 *
 * `state` is your state with the other cards' drafts planned on top
 * (`draftedState`): Alex's payment sees the share a drafted split gives him,
 * and not one another drafted payment already takes.
 */
export function PaybackCard({ view, state, draft, onAnswer, onWorking, category }: CardProps & { view: RowView; state: TabState }) {
  const thisYear = useThisYear();
  const { row } = view;
  const ledger = state.ledger;
  // People the server knows. Another card's draft can plan someone new (an id only this screen has): an answer here
  // never names them by that id, and their planned shares aren't offered (Confirm makes them with their real id).
  const tab = useTabView();
  const savedState = tab.state;
  const saved = savedState.ledger.people;
  const a = draft?.draft.answer;
  // Who sent it: as you drafted it, else who Tab knows them to be (a name you told it before, or their own), else
  // not said yet ("Who is this?"). Only people the server knows are matched.
  const match = useMemo(() => {
    const r = ledger.rows.find((x) => x.id === row.id);
    const m = r ? senderMatch(ledger, r) : null;
    return m && saved.some((p) => p.id === m.person) ? m : null;
  }, [ledger, row.id, saved]);
  const [sender, setSender] = useState<Sender | null>(() => draftedSender(a, ledger) ?? (match ? { person: match.person } : null));
  const senderPerson = sender && "person" in sender ? sender.person : null;
  // No one said yet: a purchase list waits for a sender.
  const noSender = sender === null;
  // What the card would save with nothing said is what the row is now (one rule with Activity's type): money in that
  // could be someone paying you back is a Payback waiting for who sent it ("Who is this?"); income stays income.
  const waitsForWho = view.labels.type === "Payback";
  const how = match && senderPerson === match.person ? match.how : null;
  const raw = useMemo(() => suggestPayback(ledger, row.id, NEW_YORK, senderPerson ?? undefined), [ledger, row.id, senderPerson]);
  // Someone new, or no one said yet: no one's shares to offer.
  const suggestion = knownSender(raw && senderPerson === null ? { ...raw, person: null, shares: [] } : raw, saved);
  const person = suggestion?.person ?? null;
  const shares = suggestion?.shares ?? [];
  const owes = person !== null && shares.length > 0;
  // Which view shows, and where Back goes (`money-in-views.ts`); each view's answer lives in its own state below.
  const [views, setViews] = useState<MoneyInViews>(() => firstView(owes, a?.kind));
  const shown = onScreen(views, owes);
  // A drafted link opens with its shares ticked, and only those.
  const [ticks, setTicks] = useState<Record<string, boolean> | null>(() =>
    a?.kind === "link" ? Object.fromEntries([...shares.map((s) => [key(s.share), false] as const), ...a.picks.map((p) => [key(p.share), true] as const)]) : null,
  );
  const [problem, setProblem] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  // You've changed something on the card (a tick, a pick, an amount): only then does leaving it keep an answer.
  const [touched, setTouched] = useState(false);
  // What the rest of the payment is when the picks leave some, chosen in the footer (`RestOfPayment`): left on it, to start.
  const [restIsIncome, setRestIsIncome] = useState(a?.kind === "paidBackFor" && !!a.restIsIncome);
  const onAsked = useCallback((a: Asked) => {
    setAsked(a);
    setProblem("");
  }, []);
  // Every purchase and every charge, as saved (read from the server when a money-in card is on screen), with the other
  // cards' drafts laid on the rows they touch: each share that's only drafted marked so.
  const lists = useMoneyIn();
  const draftsOn = useMemo(() => draftedRows(tab), [tab]);
  const purchases = useMemo(() => (lists ? plannedPurchases(lists.purchases, savedState, state, draftsOn) : null), [lists, savedState, state, draftsOn]);
  // The one list of charges a refund can be from (the Refund sheet's), on the same state the card reads; undefined until it's here.
  const refundable = useMemo(() => (lists ? refundChoicesFrom(state, row.id, plannedCharges(lists.charges, state, draftsOn)) : undefined), [lists, state, row.id, draftsOn]);
  const balances = useMemo(() => openBalances(state), [state]);
  // Nothing is ticked for you: which shares it pays back is yours to say.
  const isTicked = (share: ShareRef) => ticks?.[key(share)] ?? false;
  const fill = fillShares(shares, (s) => isTicked(s.share), suggestion?.budget ?? 0);
  const linked = fill.picks.reduce((a, p) => a + p.amount, 0);
  // Matched by name against your real people only: someone only planned is "someone new", answered by name.
  // In the faces' one order (most split with first): "Who is this?" lists them so before you type.
  const people = useFaceOrder(namable(ledger.people, saved).filter((p) => p.id !== ME));
  const nameOf = (id: PersonId) => people.find((p) => p.id === id)?.name ?? "Someone";
  /** A share in a few words, and the day it dates from. */
  const describe = (share: ShareRef): { what: string; date: string | undefined } => {
    if ("startingBalanceId" in share) {
      const balance = ledger.startingBalances.find((b) => b.id === share.startingBalanceId);
      return { what: balance ? owedBeforeTabLabel(nameOf(balance.person)) : sentence(OWED_BEFORE_TAB), date: balance?.date };
    }
    const r = ledger.rows.find((x) => x.id === share.rowId);
    return {
      what: r ? purchaseWords(state, r) : "A row",
      date: r ? rowDate(r) : undefined,
    };
  };

  // The card says who sent it (Who is this?): the link carries them, so the payment's name is remembered as them.
  const linkAnswer = (): Change => ({ kind: "link", paymentRowId: row.id, picks: fill.picks, ...(senderPerson ? { sender: senderPerson } : {}) });
  // Each view's own answer, worked out from that view's own state.
  const answers: Record<MoneyInView, ViewAnswer> = {
    shares: fill.picks.length > 0 ? { change: linkAnswer() } : { problem: "Tick a share it paid back, or choose Something else." },
    // No one said yet: a payback waits for who sent it (Income or a gift is its own button); income is income.
    paidFor: noSender
      ? waitsForWho
        ? { problem: "Say who sent it first, or tap Income or a gift" }
        : { change: { kind: "notPayback", paymentRowId: row.id } }
      : (asked ?? { problem: "Tap what it paid you back for" }),
    // A refund is answered by tapping its charge: Enter has nothing to send.
    refund: { problem: refundable?.charges.length ? "Tap the charge it refunds." : "There's no charge to pick here: tap Not a refund." },
  };
  // Enter and the main button answer with everything you did so far, even a tick a moment ago (`useNow`).
  const save = useNow(() => {
    const answer = mainAnswer(views, owes, answers);
    if ("problem" in answer) {
      setProblem(answer.problem);
      // "Who is this?" is the question: the search is where you answer it.
      if (noSender && waitsForWho) cardRef.current?.querySelector<HTMLInputElement>('[data-testid="who-is-this"] input')?.focus();
      return;
    }
    onAnswer(answer.change);
  });
  // Some of it is linked already (a card back in To review for what's left, `withMoneyLeft`): what's left is linked
  // here, or kept as income, the one way to close it that keeps its links ("Keep $0.55 as income").
  const left = view.left ?? 0;
  const partLinked = left > 0 && left < row.amount;
  const notPayback = () =>
    onAnswer(partLinked ? { kind: "setRestIsIncome", paymentRowId: row.id, restIsIncome: true } : { kind: "notPayback", paymentRowId: row.id });
  const transfer = () => onAnswer({ kind: "setType", rowId: row.id, type: "Transfer" });
  const refund = (of: { id: string; name: string }) => onAnswer({ kind: "refund", rowId: row.id, of: of.id });
  const toggle = (share: ShareRef) => {
    setProblem("");
    setTouched(true);
    setTicks((t) => ({ ...(t ?? {}), [key(share)]: !isTicked(share) }));
  };
  // What leaving the card (Back, a jump, Close) keeps as its draft: by the same rule as Enter, the view on screen's own
  // answer (none on Refund, or while that view has nothing to send), once you've changed something on the card.
  const onScreenAnswer = mainAnswer(views, owes, answers);
  const working = "change" in onScreenAnswer ? onScreenAnswer.change : null;
  const workingKey = touched ? JSON.stringify(working) : "";
  useEffect(() => {
    if (touched) onWorking(working);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reported when what it would answer changes
  }, [workingKey]);
  const open = (to: MoneyInView) => {
    setViews((v) => go(v, to, owes));
    setProblem("");
  };
  /** Who is this? A new answer starts the card again from them: their open shares when they owe you, else what it paid back for. */
  const pickSender = (next: Sender) => {
    setSender(next);
    setTicks(null);
    setViews({ shown: "shares", from: null });
    setProblem("");
    setTouched(true);
  };
  const goBack = () => {
    setViews((v) => back(v, owes));
    setProblem("");
  };

  // 1–9 tick shares (on the shares view), ↵ answers the view on screen, N not a payback, T transfer.
  useKeys((event) => {
    if (!plainKey(event)) return;
    const k = event.key.toLowerCase();
    const digit = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
    const share = shown === "shares" ? shares[digit] : undefined;
    if (share) toggle(share.share);
    else if (event.key === "Enter" && enterSaves(event.target)) save();
    // Refund's view has no Income or Transfer buttons, so no keys for them either (the hints say the same).
    else if (k === "n" && shown !== "refund") notPayback();
    else if (k === "t" && shown !== "refund") transfer();
    else return;
    event.preventDefault();
  });

  /** A view's wrapper: always mounted, so its answer survives; shown only when it's the one on screen. */
  const viewBox = (v: MoneyInView) => ({ "data-view": v, className: shown === v ? "contents" : "hidden" });
  const showShares = shown === "shares";
  // Once something is ticked in "What did Sam pay you back for?", the footer says what Save does and what happens to
  // the rest, next to the button (the same footer as the Link sheet's).
  const footer = shown === "paidFor" && !noSender && !!asked?.picked;

  // Who the row says paid you, and how ("Alex Chen paid you · Zelle"); a bank's own words ("Mobile deposit") stay its name.
  const title = row.party ? `${row.party} paid you${row.via ? ` · ${row.via}` : ""}` : row.name;
  // The day first: it says more about who sent it than the account does (the card's head truncates the end).
  const meta = [formatDay(view.date, thisYear, { weekday: true }), shortAccountLabel(view)].join(" · ");
  // A face for whoever sent it: theirs once you said who, else the sender as the row names them, muted (never the
  // row's own first letter, "Z" from "Zelle from…"); a bank's own words ("Mobile deposit") keep the row's tile.
  const tile = person ? <Avatar name={nameOf(person)} size="lg" /> : row.party ? <Avatar name={row.party} size="lg" muted /> : undefined;

  return (
    <div ref={cardRef} className="flex flex-col gap-4">
      <Card label={`${row.name}, ${formatCents(row.amount, row.currency, { signed: true })}`}>
        <CardHead name={row.name} title={title} tile={tile} logoUrl={row.logoUrl} meta={meta} amount={row.amount} currency={row.currency} />
        {category}
        {partLinked && (
          <p data-testid="money-left" className="-mt-2 font-medium text-attention">
            {formatCents(left)} left of {formatCents(row.amount)} · link it, or keep it as income
          </p>
        )}
        {row.venmoNote && (
          <p data-testid="venmo-note" className="-mt-2 text-muted-foreground">
            &ldquo;{row.venmoNote}&rdquo;
          </p>
        )}
        {shown !== "refund" && noSender && (
          <div className="flex flex-col gap-1">
            <h3 data-testid="whats-this" className="text-title font-semibold">
              What&apos;s this {formatCents(row.amount, row.currency)}?
            </h3>
            {/* Two questions on one card read as one: someone paying you back starts with who; otherwise it's income. */}
            <p className="text-caption text-muted-foreground">
              {waitsForWho ? "If someone paid you back, say who. If not, it's income or a gift." : "It counts as income. If someone paid you back, say who."}
            </p>
          </div>
        )}
        {shown !== "refund" && (
          <WhoIsThis sentAs={row.party ?? row.name} isName={!!row.party} people={people} sender={sender} how={how} onChange={pickSender} />
        )}
        {owes && person !== null && (
          <div {...viewBox("shares")}>
          <div className="flex flex-col gap-3">
            <h3 className="text-title font-semibold">Is this {firstName(nameOf(person))} paying you back?</h3>
            <ul aria-label={`${nameOf(person)}'s open shares`} className="flex flex-col divide-y">
              {shares.map((s) => {
                const on = isTicked(s.share);
                const pick = fill.picks.find((p) => sameRef(p.share, s.share));
                const { what, date } = describe(s.share);
                // Another card's draft makes this share: linking to it is a draft too, and Confirm saves the split first.
                const drafted = onlyDrafted(savedState, s.share);
                return (
                  <li key={key(s.share)}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggle(s.share)}
                      className="tap flex min-h-14 w-full items-center gap-3 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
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
                        <span className="truncate">{"rowId" in s.share ? `${firstName(nameOf(person))}'s share of ${what}` : what}</span>
                        <span className="text-caption text-muted-foreground">
                          {date ? formatDay(date, thisYear, { weekday: true }) : ""}
                          {on && pick && pick.amount < s.open ? ` · ${formatCents(s.open - pick.amount)} stays open` : ""}
                        </span>
                        {drafted && <span className="text-caption font-medium text-attention">Drafted in To review</span>}
                      </span>
                      <Money cents={on && pick ? pick.amount : s.open} className={cn("tabular-nums", !on && "text-muted-foreground")} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <p data-testid="left-over" className="flex items-baseline justify-between gap-3 border-t pt-3 text-caption">
              <span className="text-muted-foreground">
                {fill.leftOver > 0 ? (
                  <>
                    <Term name="xLeft" label="Left over" /> · stays on the payment to link later
                  </>
                ) : (
                  "All of it goes to these shares"
                )}
              </span>
              <Money cents={fill.leftOver} />
            </p>
          </div>
          </div>
        )}
          <div {...viewBox("refund")}>
            <div className="flex flex-col gap-3">
              <h3 className="text-title font-semibold">Refund of which charge?</h3>
              {refundable === undefined ? (
                <p className="text-muted-foreground">Finding your charges…</p>
              ) : refundable ? (
                <RefundList
                  choices={refundable}
                  picked={a?.kind === "refund" ? a.of : null}
                  year={thisYear}
                  onPick={refund}
                  noneHint="If it isn't a refund, tap Not a refund."
                />
              ) : (
                <p className="text-muted-foreground">This can&apos;t be a refund. Tap Not a refund.</p>
              )}
            </div>
          </div>
          <div {...viewBox("paidFor")}>
          <PaidBackFor
            payment={{
              id: row.id,
              name: row.name,
              left: suggestion?.budget ?? row.amount,
              date: view.date,
            }}
            sender={sender}
            purchases={purchases ?? []}
            loading={purchases === null}
            balances={balances}
            people={people}
            onAsked={onAsked}
            onEdit={() => setTouched(true)}
            restIsIncome={restIsIncome}
            inQueue
            {...(a?.kind === "paidBackFor"
              ? {
                  initial: { picked: a.picks.map((p) => ({ id: pickId(p), text: centsInput(p.amount) })) },
                }
              : {})}
          />
          </div>
        {/* Refund has no main button (a charge is tapped): what Enter is missing shows here instead. */}
        {problem && shown === "refund" && (
          <p role="alert" className="text-caption font-medium text-attention">
            {problem}
          </p>
        )}
      </Card>
      {shown !== "refund" && (
        // Never greyed out: pressing it with something missing says what, right at the button.
        <MainButton
          onClick={save}
          problem={footer ? "" : problem}
          above={
            footer && asked ? (
              <RestOfPayment
                status={asked}
                tried={!!problem}
                rest={asked.short}
                restIsIncome={restIsIncome}
                onRestIsIncome={(on) => {
                  setProblem("");
                  setTouched(true);
                  setRestIsIncome(on);
                }}
              />
            ) : undefined
          }
        >
          {noSender ? (waitsForWho ? "Who is this?" : "Income or a gift · Next") : showShares ? (linked > 0 ? `Yes, link ${formatCents(linked)} · Next` : "Link · Next") : "Save · Next"}
        </MainButton>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {shown === "shares" && <SideButton onClick={() => open("paidFor")}>Something else</SideButton>}
        {shown === "paidFor" && owes && person !== null && (
          <SideButton onClick={() => open("shares")}>{firstName(nameOf(person))}&apos;s open shares</SideButton>
        )}
        {shown === "refund" ? (
          <SideButton onClick={goBack}>Not a refund</SideButton>
        ) : (
          <>
            {(!noSender || waitsForWho) && (
              <SideButton keyName="N" onClick={notPayback}>
                {partLinked ? `Keep ${formatCents(left)} as income` : "Income or a gift"}
              </SideButton>
            )}
            <SideButton keyName="T" onClick={transfer}>
              Transfer
            </SideButton>
            <SideButton onClick={() => open("refund")}>
              Refund
            </SideButton>
          </>
        )}
      </div>
      {/* Only the keys this view has: 1–9 only over shares to tick, ↵ only with a main button. */}
      <KeyHints
        keys={[
          showShares && shares.length > 0 && (shares.length === 1 ? "1 ticks the share" : `1–${Math.min(9, shares.length)} tick shares`),
          shown !== "refund" && "↵ next",
          shown !== "refund" && (partLinked ? "N keep it as income" : "N income or a gift"),
          shown !== "refund" && "T transfer",
        ]}
      />
    </div>
  );
}

/** Who a drafted answer says sent it: the person whose shares a link pays, or a payback's sender; none for other answers. */
function draftedSender(answer: Change | null | undefined, ledger: TabState["ledger"]): Sender | null {
  if (answer?.kind === "paidBackFor") return answer.from;
  if (answer?.kind !== "link") return null;
  if (answer.sender) return { person: answer.sender };
  const share = answer.picks[0]?.share;
  if (!share) return null;
  const person = "rowId" in share ? share.person : ledger.startingBalances.find((b) => b.id === share.startingBalanceId)?.person;
  return person ? { person } : null;
}

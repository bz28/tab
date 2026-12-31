"use client";

import { fillShares, ME, NEW_YORK, sameRef, suggestPayback, type PersonId, type ShareRef } from "@tab/ledger";
import { Check } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Avatar } from "@/components/avatar";
import { PaidBackFor, type Asked } from "@/components/money-in/paid-back-for";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { openBalances, purchaseWords, purchasesFor } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import { firstName } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { accountLabel, formatDay, rowDate, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

import { Card, CardHead, enterSaves, MainButton, plainKey, SideButton, type CardSave } from "./parts";

const key = (share: ShareRef) => ("rowId" in share ? `${share.rowId}:${share.person}` : `balance:${share.startingBalanceId}`);

/**
 * A money-in card. When the sender (matched by their exact name; Venmo names
 * who paid) owes you something: "Is Alex paying you back?", their open
 * shares ticked oldest first as far as the payment goes, with what's left
 * over. Otherwise, or when you say it's something else: "What did Sean pay
 * you back for?", a plain list of your purchases (`PaidBackFor`). Not a
 * payback, Transfer and Refund are always one tap away. Nothing is saved
 * until you press a button.
 */
export function PaybackCard({ view, busy, onSave }: { view: RowView; busy: boolean; onSave: CardSave }) {
  const tab = useTabView();
  const { row } = view;
  const ledger = tab.state.ledger;
  const suggestion = useMemo(() => suggestPayback(ledger, row.id, NEW_YORK), [ledger, row.id]);
  const person = suggestion?.person ?? null;
  const shares = suggestion?.shares ?? [];
  const owes = person !== null && shares.length > 0;
  const [mode, setMode] = useState<"shares" | "purchases" | "refund">(owes ? "shares" : "purchases");
  const [ticks, setTicks] = useState<Record<string, boolean> | null>(null);
  const [problem, setProblem] = useState("");
  const [asked, setAsked] = useState<Asked | null>(null);
  const onAsked = useCallback((a: Asked) => {
    setAsked(a);
    setProblem("");
  }, []);
  const purchases = useMemo(() => purchasesFor(tab.state), [tab.state]);
  const balances = useMemo(() => openBalances(tab.state), [tab.state]);
  const isTicked = (share: ShareRef) => ticks?.[key(share)] ?? suggestion?.ticked.some((t) => sameRef(t, share)) ?? false;
  const fill = fillShares(shares, (s) => isTicked(s.share), suggestion?.budget ?? 0);
  const linked = fill.picks.reduce((a, p) => a + p.amount, 0);
  const people = ledger.people.filter((p) => p.id !== ME);
  const nameOf = (id: PersonId) => people.find((p) => p.id === id)?.name ?? "Someone";
  const showShares = mode === "shares" && owes && person !== null;
  /** A share in a few words, and the day it dates from. */
  const describe = (share: ShareRef): { what: string; date: string | undefined } => {
    if ("startingBalanceId" in share)
      return {
        what: "Starting balance",
        date: ledger.startingBalances.find((b) => b.id === share.startingBalanceId)?.date,
      };
    const r = ledger.rows.find((x) => x.id === share.rowId);
    return {
      what: r ? purchaseWords(tab.state, r) : "A row",
      date: r ? rowDate(r) : undefined,
    };
  };

  const save = () => {
    if (showShares) {
      if (fill.picks.length === 0) return setProblem("Tick a share it paid back, or choose Something else.");
      const left = fill.leftOver > 0 ? ` · ${formatCents(fill.leftOver)} left` : "";
      return onSave(
        { kind: "link", paymentRowId: row.id, picks: fill.picks },
        {
          kind: "payback",
          words: `Linked ${formatCents(linked)} from ${firstName(nameOf(person))} · ${fill.picks.length === 1 ? "1 share" : `${fill.picks.length} shares`} paid back${left}`,
        },
      );
    }
    if (!asked || "problem" in asked) return setProblem(asked && "problem" in asked ? asked.problem : "Tap what it paid you back for");
    onSave(asked.change, { kind: "payback", words: asked.words });
  };
  const notPayback = () => onSave({ kind: "notPayback", paymentRowId: row.id }, { kind: "other", words: `${row.name}: income or a gift, not a payback` });
  const transfer = () =>
    onSave({ kind: "setType", rowId: row.id, type: "Transfer" }, { kind: "other", words: `${row.name}: a transfer between your accounts` });
  const refund = (of: { id: string; name: string }) =>
    onSave({ kind: "refund", rowId: row.id, of: of.id }, { kind: "other", words: `${row.name}: a refund of ${of.name}` });
  const toggle = (share: ShareRef) => {
    setProblem("");
    setTicks((t) => ({ ...(t ?? {}), [key(share)]: !isTicked(share) }));
  };
  const switchTo = (next: typeof mode) => {
    setMode(next);
    setProblem("");
  };

  // 1–9 tick shares, ↵ saves, N not a payback, T transfer.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!plainKey(event)) return;
      const k = event.key.toLowerCase();
      const digit = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
      const share = showShares ? shares[digit] : undefined;
      if (share) toggle(share.share);
      else if (event.key === "Enter" && enterSaves(event.target)) save();
      else if (k === "n") notPayback();
      else if (k === "t") transfer();
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const title = showShares ? `${row.name} paid you` : row.name;
  const meta = [accountLabel(view.account), formatDay(view.date)].join(" · ");
  const tile = person ? <Avatar name={nameOf(person)} size="lg" /> : undefined;

  return (
    <div className="flex flex-col gap-4">
      <Card label={`${row.name}, ${formatCents(row.amount, row.currency, { signed: true })}`}>
        <CardHead title={title} tile={tile} logoUrl={row.logoUrl} meta={meta} amount={row.amount} currency={row.currency} />
        {row.venmoNote && (
          <p data-testid="venmo-note" className="-mt-2 text-muted-foreground">
            &ldquo;{row.venmoNote}&rdquo;
          </p>
        )}
        {showShares ? (
          <div className="flex flex-col gap-3">
            <h3 className="text-title font-semibold">Is this {firstName(nameOf(person))} paying you back?</h3>
            <ul aria-label={`${nameOf(person)}'s open shares`} className="flex flex-col divide-y">
              {shares.map((s, i) => {
                const on = isTicked(s.share);
                const pick = fill.picks.find((p) => sameRef(p.share, s.share));
                const { what, date } = describe(s.share);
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
                        <span className="truncate">{"rowId" in s.share ? `${firstName(nameOf(person))}'s share of ${what}` : `What ${firstName(nameOf(person))} owed before Tab`}</span>
                        <span className="text-caption text-muted-foreground">
                          {date ? formatDay(date) : ""}
                          {i === 0 && shares.length > 1 ? " · oldest" : ""}
                          {on && pick && pick.amount < s.open ? ` · ${formatCents(s.open - pick.amount)} stays open` : ""}
                        </span>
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
        ) : (
          <PaidBackFor
            payment={{
              id: row.id,
              name: row.name,
              left: suggestion?.budget ?? row.amount,
            }}
            from={person ? nameOf(person) : (row.party ?? row.name)}
            purchases={purchases}
            balances={balances}
            people={people}
            refund={mode === "refund"}
            onAsked={onAsked}
            onRefund={refund}
          />
        )}
        {problem && (
          <p role="alert" className="text-caption font-medium text-attention">
            {problem}
          </p>
        )}
      </Card>
      {mode !== "refund" && (
        <MainButton busy={busy} onClick={save}>
          {showShares ? `Yes, link ${formatCents(linked)} · Next` : "Save · Next"}
        </MainButton>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {showShares && <SideButton onClick={() => switchTo("purchases")}>Something else</SideButton>}
        {mode === "purchases" && owes && person !== null && (
          <SideButton onClick={() => switchTo("shares")}>{firstName(nameOf(person))}&apos;s open shares</SideButton>
        )}
        {mode === "refund" ? (
          <SideButton onClick={() => switchTo(owes ? "shares" : "purchases")}>Back</SideButton>
        ) : (
          <>
            <SideButton keyName="N" onClick={notPayback}>
              Income or a gift
            </SideButton>
            <SideButton keyName="T" onClick={transfer}>
              Transfer
            </SideButton>
            <SideButton onClick={() => switchTo("refund")}>Refund</SideButton>
          </>
        )}
      </div>
    </div>
  );
}

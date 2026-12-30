"use client";

import { fillShares, ME, NEW_YORK, sameRef, suggestPayback, type PersonId, type ShareRef } from "@tab/ledger";
import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Avatar } from "@/components/avatar";
import { Money } from "@/components/money";
import { openShares } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import { firstName } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { accountLabel, formatDay, rowDate, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

import { Card, CardHead, enterSaves, MainButton, plainKey, SideButton, type CardSave } from "./parts";

const key = (share: ShareRef) => ("rowId" in share ? `${share.rowId}:${share.person}` : `balance:${share.startingBalanceId}`);

/**
 * A money-in card: "Is <person> paying you back?" The sender is matched to a
 * person by their exact name (Venmo names who paid); with no exact match the
 * card asks who it's from and never guesses. Their open shares are ticked
 * oldest first, as far as the payment goes, with what's left over. Nothing
 * is linked until you press Yes.
 */
export function PaybackCard({ view, busy, onSave, linkHref }: { view: RowView; busy: boolean; onSave: CardSave; linkHref: string }) {
  const tab = useTabView();
  const { row } = view;
  const ledger = tab.state.ledger;
  // null: the sender Tab matched by name (if any); "ask": you said it's someone else; an id: you picked them.
  const [chosen, setChosen] = useState<PersonId | "ask" | null>(null);
  const suggestion = useMemo(() => {
    const s = suggestPayback(ledger, row.id, NEW_YORK, chosen && chosen !== "ask" ? chosen : undefined);
    return s && chosen === "ask" ? { ...s, person: null, shares: [], ticked: [] } : s;
  }, [ledger, row.id, chosen]);
  const [ticks, setTicks] = useState<Record<string, boolean> | null>(null);
  const [problem, setProblem] = useState("");
  const person = suggestion?.person ?? null;
  const shares = suggestion?.shares ?? [];
  const isTicked = (share: ShareRef) => ticks?.[key(share)] ?? (suggestion?.ticked.some((t) => sameRef(t, share)) ?? false);
  const fill = fillShares(shares, (s) => isTicked(s.share), suggestion?.budget ?? 0);
  const linked = fill.picks.reduce((a, p) => a + p.amount, 0);
  const nameOf = (id: PersonId) => ledger.people.find((p) => p.id === id)?.name ?? "Someone";
  const owing = openShares(tab.state).filter((p) => p.person !== ME);
  const matched = !chosen && person !== null;
  /** A share in a few words, and the day it dates from. */
  const describe = (share: ShareRef): { what: string; date: string | undefined } => {
    if ("startingBalanceId" in share) return { what: "Starting balance", date: ledger.startingBalances.find((b) => b.id === share.startingBalanceId)?.date };
    const r = ledger.rows.find((x) => x.id === share.rowId);
    return { what: r?.name ?? "A row", date: r ? rowDate(r) : undefined };
  };

  const link = () => {
    // No one to link to (or they owe nothing): the main button says Not a payback, and does it.
    if (!person || shares.length === 0) return notPayback();
    if (fill.picks.length === 0) return setProblem("Tick a share it paid back, or choose Not a payback.");
    const left = fill.leftOver > 0 ? ` · ${formatCents(fill.leftOver)} left` : "";
    onSave(
      { kind: "link", paymentRowId: row.id, picks: fill.picks },
      { kind: "payback", words: `Linked ${formatCents(linked)} from ${firstName(nameOf(person))} · ${fill.picks.length === 1 ? "1 share" : `${fill.picks.length} shares`} paid back${left}` },
    );
  };
  const notPayback = () => onSave({ kind: "notPayback", paymentRowId: row.id }, { kind: "other", words: `${row.name}: income, not a payback` });
  const transfer = () => onSave({ kind: "setType", rowId: row.id, type: "Transfer" }, { kind: "other", words: `${row.name}: a transfer between your accounts` });
  const toggle = (share: ShareRef) => {
    setProblem("");
    setTicks((t) => ({ ...(t ?? {}), [key(share)]: !isTicked(share) }));
  };
  const choose = (id: PersonId | "ask") => {
    setChosen(id);
    setTicks(null);
    setProblem("");
  };

  // 1–9 tick shares, ↵ links (or Not a payback), N not a payback, T transfer.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!plainKey(event)) return;
      const k = event.key.toLowerCase();
      const digit = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
      const share = person ? shares[digit] : undefined;
      const who = !person ? owing[digit] : undefined;
      if (share) toggle(share.share);
      else if (who) choose(who.person);
      else if (event.key === "Enter" && enterSaves(event.target)) link();
      else if (k === "n") notPayback();
      else if (k === "t") transfer();
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const title = matched ? `${row.name} paid you` : row.name;
  const meta = [accountLabel(view.account), formatDay(view.date)].join(" · ");
  const tile = matched && person ? <Avatar name={nameOf(person)} size="lg" /> : undefined;

  return (
    <div className="flex flex-col gap-4">
      <Card label={`${row.name}, ${formatCents(row.amount, row.currency, { signed: true })}`}>
        <CardHead title={title} tile={tile} logoUrl={row.logoUrl} meta={meta} amount={row.amount} currency={row.currency} />
        {person ? (
          <div className="flex flex-col gap-3">
            <h3 className="text-title font-semibold">Is this {firstName(nameOf(person))} paying you back?</h3>
            {shares.length === 0 ? (
              <p className="text-muted-foreground">{firstName(nameOf(person))} doesn&apos;t owe you anything right now.</p>
            ) : (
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
                          className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border", on ? "border-positive bg-positive text-white" : "bg-card")}
                        >
                          {on && <Check className="size-4" strokeWidth={3} />}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate">
                            {what} · {"rowId" in s.share ? `${firstName(nameOf(person))}'s share` : "before Tab"}
                          </span>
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
            )}
            <p data-testid="left-over" className="flex items-baseline justify-between border-t pt-3 text-caption">
              <span className="text-muted-foreground">Left over</span>
              <Money cents={fill.leftOver} />
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <h3 className="text-title font-semibold">Is someone paying you back?</h3>
            <p className="text-caption text-muted-foreground">
              Tab didn&apos;t find anyone named &ldquo;{row.name}&rdquo;, so it won&apos;t guess. Tap who sent it, or choose Not a payback.
            </p>
            {owing.length > 0 ? (
              <ul aria-label="Who sent it" className="flex flex-wrap gap-x-1 gap-y-3">
                {owing.map((p, i) => (
                  <li key={p.person}>
                    <button
                      type="button"
                      data-face
                      onClick={() => choose(p.person)}
                      aria-label={`${p.name} (${i + 1})`}
                      className="tap press flex w-16 flex-col items-center gap-1.5 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                    >
                      <Avatar name={p.name} size="lg" />
                      <span className="max-w-16 truncate text-caption text-muted-foreground">{firstName(p.name)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No one owes you anything right now.</p>
            )}
          </div>
        )}
        {problem && (
          <p role="alert" className="text-caption font-medium text-attention">
            {problem}
          </p>
        )}
      </Card>
      <MainButton busy={busy} onClick={link}>{person && shares.length > 0 ? `Yes, link ${formatCents(linked)} · Next` : "Not a payback · Next"}</MainButton>
      <div className="flex flex-wrap justify-center gap-2">
        <Link
          href={linkHref}
          className="tap press inline-flex h-11 items-center rounded-full bg-secondary px-4 font-semibold text-secondary-foreground hover:bg-secondary/80 md:border md:bg-card md:font-medium md:hover:bg-accent"
        >
          Pick other shares
        </Link>
        {person && shares.length > 0 && (
          <SideButton keyName="N" onClick={notPayback}>
            Not a payback
          </SideButton>
        )}
        {person && <SideButton onClick={() => choose("ask")}>Someone else</SideButton>}
        <SideButton keyName="T" onClick={transfer}>
          Transfer
        </SideButton>
      </div>
    </div>
  );
}

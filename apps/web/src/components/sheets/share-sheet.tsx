"use client";

import Link from "next/link";
import { useState } from "react";

import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";
import type { Change } from "@/lib/labels/changes";
import type { ShareSheet as Sheet } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import * as actions from "@/lib/server/labels/actions";
import { cn } from "@/lib/utils";

import { SaveBar, Section } from "./parts";
import { SaveNotice, usePreview, useSave } from "./use-change";

type Way = "link" | "cash" | "onMe" | "open";

/**
 * One person's share of a row, and the ways it ends: link a payment (money in
 * from any account, theirs first, newest first), paid in cash, on me (it
 * becomes your spend), or leave it open. Each settlement can be taken off.
 */
export function ShareSheet({ sheet, year }: { sheet: Sheet; year: string }) {
  const { share, row } = sheet;
  const [way, setWay] = useState<Way>("link");
  const [payment, setPayment] = useState<string | null>(null);
  const { busy, notice, save, undo } = useSave();
  const ref = { rowId: row.id, person: share.person };

  const sheetKey = JSON.stringify(sheet);
  const [seen, setSeen] = useState(sheetKey);
  if (seen !== sheetKey) {
    setSeen(sheetKey);
    setPayment(null);
  }

  const asked: Change | null =
    way === "link" && payment ? { kind: "link", paymentRowId: payment, picks: [{ share: ref }] } : way === "cash" ? { kind: "paidInCash", share: ref } : way === "onMe" ? { kind: "onMe", share: ref } : null;
  const { preview, checking } = usePreview(share.open > 0 ? asked : null, sheetKey);
  const piece = preview?.ok ? preview.pieces[0] : undefined;
  const error = preview && !preview.ok ? preview.error : null;
  const canSave = !busy && !checking && !error && !!asked && !!preview?.ok && preview.changed;

  const onSave = () => {
    if (!asked) return;
    const { kind, ...input } = asked;
    if (kind === "link") return void save(() => actions.link(input as never), `Linked to ${share.name}'s share`);
    if (kind === "paidInCash") return void save(() => actions.paidInCash(input as never), "Marked paid in cash");
    return void save(() => actions.onMe(input as never), `${share.name}'s share is on you`);
  };

  return (
    // Still while a save is on its way back, so no edit is lost when the saved sheet arrives.
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-0.5 rounded-xl border bg-card p-4">
          <span className="text-caption text-muted-foreground">
            <Term name="share" label={`${share.name}'s share`} />
          </span>
          <Money cents={share.amount} className="text-title font-semibold" />
        </div>
        <div className="flex flex-col gap-0.5 rounded-xl border bg-card p-4">
          <span className="text-caption text-muted-foreground">Still owes</span>
          <Money cents={share.open} className={cn("text-title font-semibold", share.open > 0 && "text-attention")} />
        </div>
      </div>

      {share.settled.length > 0 && (
        <Section title="Settled by">
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {share.settled.map((s) => (
              <li key={s.kind === "link" ? `link:${s.payment.id}` : s.kind} data-testid="settled" className="flex min-h-14 items-center gap-3 px-4 py-2">
                <div className="flex min-w-0 flex-1 flex-col">
                  {s.kind === "link" ? (
                    <>
                      <Link href={`/activity/${s.payment.id}/link`} className="truncate font-medium">
                        {s.payment.name} · {s.payment.account}
                      </Link>
                      <span className="text-caption text-muted-foreground">
                        <Term name="link" label="linked" /> · {formatDay(s.payment.date, year)}
                      </span>
                    </>
                  ) : s.kind === "cash" ? (
                    <span className="font-medium">Paid in cash</span>
                  ) : (
                    <>
                      <Term name="onMe" className="font-medium" />
                      <span className="text-caption text-muted-foreground">now your spend</span>
                    </>
                  )}
                </div>
                <Money cents={s.amount} className="font-medium" />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void save(
                      () =>
                        s.kind === "link"
                          ? actions.unlink({ paymentRowId: s.payment.id, share: ref })
                          : actions.unsettle({ settlement: s.kind, share: ref }),
                      s.kind === "link" ? "Unlinked" : s.kind === "cash" ? "No longer paid in cash" : "No longer on you",
                    )
                  }
                >
                  {s.kind === "link" ? "Unlink" : "Undo"}
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {share.owed === 0 ? (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">Nobody owes you anything on this row.</p>
      ) : share.open === 0 ? (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">{share.name} is settled on this.</p>
      ) : (
        <Section title="How it ends">
          <div role="radiogroup" aria-label="How it ends" className="flex flex-col gap-2">
            {(
              [
                ["link", "Link a payment", "Money in from any account"],
                ["cash", "Paid in cash", "Settled, nothing to link"],
                ["onMe", "On me", `${formatCents(share.open)} becomes your spend`],
                ["open", "Leave it open", `${share.name} still owes ${formatCents(share.open)}`],
              ] as const
            ).map(([value, title, hint]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={way === value}
                onClick={() => setWay(value)}
                className={cn("flex flex-col items-start rounded-xl border px-4 py-3 text-left", way === value ? "border-primary bg-primary-soft" : "bg-card")}
              >
                <span className="font-medium">{title}</span>
                <span className="text-caption text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>
        </Section>
      )}

      {share.open > 0 && way === "link" && (
        <Section title="Money in, newest first">
          {sheet.moneyIn.length === 0 ? (
            <p className="rounded-xl border bg-card p-4 text-muted-foreground">No money in is waiting to be linked.</p>
          ) : (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {sheet.moneyIn.map((m) => (
                <li key={m.id}>
                  <label data-testid="money-in" className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2">
                    <input type="radio" name="payment" className="size-5 accent-primary" checked={payment === m.id} onChange={() => setPayment(m.id)} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{m.name}</span>
                      <span className="text-caption text-muted-foreground">
                        {m.account} · {formatDay(m.date, year)}
                      </span>
                    </span>
                    <span className="flex flex-col items-end">
                      <Money cents={m.amount} signed colorIn className="font-medium" />
                      {m.left !== m.amount && <span className="text-caption text-attention">{formatCents(m.left)} left</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />

      {share.open > 0 && way !== "open" && (
        <SaveBar
          action={
            <Button onClick={onSave} disabled={!canSave}>
              Save
            </Button>
          }
        >
          {error ? (
            <span className="font-medium text-destructive">{error}</span>
          ) : checking ? (
            <span className="text-muted-foreground">Checking…</span>
          ) : way === "link" && !payment ? (
            <span className="text-muted-foreground">Pick a payment</span>
          ) : way === "link" && piece ? (
            <span>
              Links <Money cents={piece.amount} />
              {piece.open > 0 ? (
                <>
                  {" "}
                  · still owes <Money cents={piece.open} />
                </>
              ) : (
                " · settled"
              )}
            </span>
          ) : way === "onMe" ? (
            <span>
              <Term name="onMe" label="On me" />: now your spend
            </span>
          ) : (
            <span>Settled in cash</span>
          )}
        </SaveBar>
      )}
    </fieldset>
  );
}

"use client";

import { useEffect, useState } from "react";

import { Term } from "@/components/info-tip";
import { Unlink } from "@/components/links/unlink";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";
import type { Change } from "@/lib/labels/changes";
import type { ShareSheet as Sheet } from "@/lib/labels/sheets";
import { paidHowWords } from "@/lib/labels/words";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { SheetLink } from "./sheet-link";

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
  // Save is never greyed out (DESIGN.md): pressed with nothing to save yet, it says what's missing.
  const [tried, setTried] = useState(false);
  const { busy, notice, save, undo } = useSave();
  const ref = { rowId: row.id, person: share.person };

  const sheetKey = JSON.stringify(sheet);
  const [seen, setSeen] = useState(sheetKey);
  if (seen !== sheetKey) {
    setSeen(sheetKey);
    setPayment(null);
    setTried(false);
  }

  const asked: Change | null =
    way === "link" && payment ? { kind: "link", paymentRowId: payment, picks: [{ share: ref }] } : way === "cash" ? { kind: "paidInCash", share: ref } : way === "onMe" ? { kind: "onMe", share: ref } : null;
  const { preview, checking } = usePreview(share.open > 0 ? asked : null, sheetKey);
  const piece = preview?.ok ? preview.pieces[0] : undefined;
  const error = preview && !preview.ok ? preview.error : null;
  const canSave = !busy && !checking && !error && !!asked && !!preview?.ok && preview.changed;

  // Save tapped while the check is still out: it runs once the check is back, and the sheet holds still meanwhile.
  const [waiting, setWaiting] = useState(false);
  const onSave = () => {
    setTried(true);
    if (asked && checking && !busy) return setWaiting(true);
    if (!canSave || !asked) return;
    const words = asked.kind === "link" ? `Linked to ${share.name}'s share` : asked.kind === "paidInCash" ? "Marked paid in cash" : `${share.name}'s share is on you`;
    void save(asked, words);
  };

  useEffect(() => {
    if (!waiting || checking) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWaiting(false);
    onSave();
    // Only when the check lands; onSave is fresh each render and reads the latest preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, checking]);

  return (
    // Still while a save is on its way back, so no edit is lost when the saved sheet arrives.
    <fieldset disabled={busy || waiting} aria-busy={busy || waiting} className="flex min-w-0 flex-col gap-6">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-0.5 rounded-xl border bg-card p-4">
          <span className="text-caption text-muted-foreground">
            <Term name="share" label="Their share" />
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
          <ul className="divide-y border-y">
            {share.settled.map((s) => (
              <li
                key={s.kind === "link" ? `link:${s.payment.id}` : s.kind === "cash" && s.paidBy ? `cash:${s.paidBy.id}` : s.kind}
                data-testid="settled"
                className="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  {s.kind === "link" ? (
                    <>
                      <SheetLink href={`/activity/${s.payment.id}/link`} className="hit font-medium">
                        <span className="block truncate">
                          {s.payment.name} · {s.payment.account}
                        </span>
                      </SheetLink>
                      <span className="text-caption text-muted-foreground">
                        <Term name="link" label="linked" /> · {formatDay(s.payment.date, year)}
                      </span>
                    </>
                  ) : s.kind === "cash" ? (
                    <>
                      <span className="font-medium">{paidHowWords(s.paidBy?.how ?? "Cash")}</span>
                      {s.paidBy && <span className="text-caption text-muted-foreground">part of a payment on {share.name}&apos;s page</span>}
                    </>
                  ) : (
                    <>
                      <Term name="onMe" className="font-medium" />
                      <span className="text-caption text-muted-foreground">now your spend</span>
                    </>
                  )}
                </div>
                <Money cents={s.amount} className="font-medium" />
                {s.kind === "cash" && s.paidBy ? (
                  // A piece of a payment another way is that payment's: it's changed or removed there, as one.
                  <Button asChild variant="ghost" size="sm">
                    <SheetLink href={`/people/${encodeURIComponent(share.person)}`}>Change it</SheetLink>
                  </Button>
                ) : s.kind === "link" ? (
                  <Unlink paymentRowId={s.payment.id} share={ref} made={s.made} who={share.name} purchase={row.name} amount={formatCents(s.amount)} save={save} busy={busy} />
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void save({ kind: "unsettle", settlement: s.kind, share: ref }, s.kind === "cash" ? "No longer paid in cash" : "No longer on you")}
                  >
                    Remove
                  </Button>
                )}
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
            <ul className="divide-y border-y">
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
            <Button onClick={onSave} disabled={busy}>
              Save
            </Button>
          }
        >
          {error ? (
            <span className="font-medium text-destructive">{error}</span>
          ) : checking ? (
            <span className="text-muted-foreground">Checking…</span>
          ) : way === "link" && !payment ? (
            <span role={tried ? "alert" : undefined} className={tried ? "font-medium text-attention" : "text-muted-foreground"}>
              Pick a payment
            </span>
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

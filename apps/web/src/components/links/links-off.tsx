"use client";

import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatCount } from "@/lib/counts";
import { effectiveLabels, findRow, madeShare, ME, owedOn, refPerson, type RowType, type Settlement, type ShareRef } from "@tab/ledger";
import { applyChange } from "@/lib/labels/apply";
import { linksOff } from "@/lib/labels/retype";
import { settlementKey } from "@/lib/labels/state";
import { OWED_BEFORE_TAB } from "@/lib/labels/words";
import type { TabView } from "@/lib/tab/screen";
import { personName, rowById } from "@/lib/tab/views";

/** The planner's clock and ids, for a plan that's only read: nothing it makes is saved. */
const READ_ONLY = { who: "user" as const, at: "2000-01-01T00:00:00.000Z", newId: () => "planned" };

/**
 * What a new type would take away, worked out by the write path's own planner on the screen's state (the same step
 * that saves it), so the screen says exactly what the change will do: other people's shares that go (a purchase made
 * a Transfer: nobody owes you for it), the paybacks on them that come loose, and a payment's own links that come off.
 * Nothing when the type takes nothing away.
 */
export function typeEffects(tab: TabView, rowId: string, type: RowType) {
  const state = tab.state;
  // A refund is saved with its charge, on its own sheet; what it takes off first is its links, the step it shares with setType.
  const planned = type === "Refund" ? linksOff(state, rowId, false) : applyChange(state, { kind: "setType", rowId, type }, READ_ONLY);
  if (typeof planned === "string" || ("ok" in planned && !planned.ok)) return null;
  const after = planned.state;
  const kept = new Set(after.ledger.settlements.map(settlementKey));
  const off = state.ledger.settlements.filter((s) => !kept.has(settlementKey(s)));
  const row = findRow(state.ledger, rowId);
  const shares = row
    ? effectiveLabels(state.ledger, row).shares.flatMap((s) => {
        const ref: ShareRef = { rowId, person: s.person };
        const owed = owedOn(state.ledger, ref);
        return s.person !== ME && owed > 0 && owedOn(after.ledger, ref) === 0 ? [{ person: s.person, owed }] : [];
      })
    : [];
  return off.length || shares.length ? { off, shares } : null;
}

/**
 * A new type that takes something away says so before it saves, and does it all in the same change: a purchase's
 * shares that go ("Nobody owes you for Via Carota: Sam Park's $22.50 share goes") and the paybacks on them, which come
 * loose to link again; money in's links, which come off. A link whose payback put someone on a purchase asks, as Unlink
 * does, whether they were in it: "and remove Sam from Pietro's Pizzeria" takes those shares off too (`takeShares`).
 */
export function LinksOff({
  tab,
  rowId,
  type,
  onPick,
  onCancel,
}: {
  tab: TabView;
  rowId: string;
  type: RowType;
  onPick: (takeShares: boolean) => void;
  onCancel: () => void;
}) {
  const state = tab.state;
  const effects = typeEffects(tab, rowId, type);
  const view = rowById(tab, rowId);
  if (!effects || !view) return null;
  const as = type === "Transfer" ? "a transfer" : type === "Refund" ? "a refund" : type;
  const first = (name: string) => name.split(" ")[0] || name;
  const nameOf = (s: Settlement) => personName(state, refPerson(state.ledger, s.share) ?? "");
  const purchaseOf = (s: Settlement) => ("rowId" in s.share ? (rowById(tab, s.share.rowId)?.row.name ?? "a purchase") : OWED_BEFORE_TAB);
  const own = effects.off.filter((s): s is Extract<Settlement, { kind: "link" }> => s.kind === "link" && s.paymentRowId === rowId);
  const onThis = effects.off.filter((s) => !own.includes(s as Extract<Settlement, { kind: "link" }>));
  const made = own.filter((s) => madeShare(state.ledger, rowId, s.share));
  const removes = made.map((s) => `${first(nameOf(s))} from ${purchaseOf(s)}`).join(" and ");
  return (
    <div role="group" aria-label={`Make it ${as}`} data-testid="links-off" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      {effects.shares.length > 0 && (
        <p>
          Making it {as} means nobody owes you for {view.row.name}:{" "}
          {effects.shares.map((s, i) => (
            <span key={s.person}>
              {i > 0 && (i === effects.shares.length - 1 ? " and " : ", ")}
              <span className="font-medium">{personName(state, s.person)}</span>&apos;s <Money cents={s.owed} />
            </span>
          ))}{" "}
          {effects.shares.length === 1 ? "share goes" : "shares go"}.
        </p>
      )}
      {onThis.length > 0 && (
        <>
          <p>What paid {effects.shares.length === 1 ? "it" : "them"} back comes loose, to link again:</p>
          <ul className="flex flex-col gap-1.5">
            {onThis.map((s) => {
              const from = s.kind === "link" ? rowById(tab, s.paymentRowId)?.row.name : undefined;
              return (
                <li key={settlementKey(s)} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{nameOf(s)}</span> · {s.kind === "link" ? (from ?? "a payment") : s.kind === "cash" ? "paid in cash" : "on me"}
                  </span>
                  <Money cents={s.amount} className="font-medium" />
                </li>
              );
            })}
          </ul>
        </>
      )}
      {own.length > 0 && (
        <>
          <p>
            Making it {as} takes {own.length === 1 ? "its link" : `its ${formatCount(own.length)} links`} off. {own.length === 1 ? "That share is" : "Those shares are"} owed again:
          </p>
          <ul className="flex flex-col gap-1.5">
            {own.map((s) => (
              <li key={settlementKey(s)} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{nameOf(s)}</span> · {purchaseOf(s)}
                </span>
                <Money cents={s.amount} className="font-medium" />
              </li>
            ))}
          </ul>
        </>
      )}
      {made.length > 0 && (
        <p className="text-caption text-muted-foreground">
          This payment put {made.map((s) => `${first(nameOf(s))} on ${purchaseOf(s)}`).join(" and ")}. If they weren&apos;t in it, take them off too.
        </p>
      )}
      <div className="flex flex-col gap-2">
        {made.length > 0 && (
          <Button className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left" onClick={() => onPick(true)}>
            {type === "Refund" ? `Remove ${removes}, then pick the charge` : `Make it ${as} and remove ${removes}`}
          </Button>
        )}
        <Button variant={made.length > 0 ? "secondary" : "default"} className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left" onClick={() => onPick(false)}>
          {type === "Refund" ? (made.length > 0 ? "Pick the charge: they still owe" : "Pick the charge") : made.length > 0 ? `Make it ${as}: they still owe` : `Make it ${as}`}
        </Button>
        <Button variant="ghost" className="w-fit" onClick={onCancel}>
          Keep it {view.labels.type === "Payback" ? "a Payback" : view.labels.type}
        </Button>
      </div>
    </div>
  );
}

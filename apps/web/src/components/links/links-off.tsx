"use client";

import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { madeShare, refPerson, type RowType } from "@tab/ledger";
import type { TabView } from "@/lib/tab/screen";
import { personName, rowById } from "@/lib/tab/views";

/**
 * Money in you're making Income or a Transfer: it's no longer a payback, so its links come off. Said before it saves,
 * each link by name ("Sam Park · Pietro's Pizzeria · $20.00: owed again"), and done in the same change. A link whose
 * payback put someone on a purchase asks, as Unlink does, whether they were in it: "and remove Sam from Pietro's
 * Pizzeria" takes those shares off too (`takeShares`), or they stay, owed.
 */
export function LinksOff({
  tab,
  paymentRowId,
  type,
  onPick,
  onCancel,
}: {
  tab: TabView;
  paymentRowId: string;
  type: RowType;
  onPick: (takeShares: boolean) => void;
  onCancel: () => void;
}) {
  const state = tab.state;
  const links = state.ledger.settlements.flatMap((s) => (s.kind === "link" && s.paymentRowId === paymentRowId ? [s] : []));
  const lines = links.map((s) => {
    const person = refPerson(state.ledger, s.share) ?? "";
    const what = "rowId" in s.share ? (rowById(tab, s.share.rowId)?.row.name ?? "a purchase") : "what they owed before Tab";
    return { s, name: personName(state, person), what, made: madeShare(state.ledger, paymentRowId, s.share) };
  });
  const made = lines.filter((l) => l.made);
  const as = type === "Transfer" ? "a transfer" : type;
  const removes = made.map((l) => `${l.name.split(" ")[0] || l.name} from ${l.what}`).join(" and ");
  return (
    <div role="group" aria-label={`Make it ${as}`} data-testid="links-off" className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <p>
        Making it {as} takes {links.length === 1 ? "its link" : `its ${links.length} links`} off. {links.length === 1 ? "That share is" : "Those shares are"} owed
        again:
      </p>
      <ul className="flex flex-col gap-1.5">
        {lines.map((l, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">{l.name}</span> · {l.what}
            </span>
            <Money cents={l.s.amount} className="font-medium" />
          </li>
        ))}
      </ul>
      {made.length > 0 && (
        <p className="text-caption text-muted-foreground">
          This payment put {made.map((l) => `${l.name.split(" ")[0] || l.name} on ${l.what}`).join(" and ")}. If they weren&apos;t in it, take them off too.
        </p>
      )}
      <div className="flex flex-col gap-2">
        {made.length > 0 && (
          <Button className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left" onClick={() => onPick(true)}>
            Make it {as} and remove {removes}
          </Button>
        )}
        <Button
          variant={made.length > 0 ? "secondary" : "default"}
          className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left"
          onClick={() => onPick(false)}
        >
          {made.length > 0 ? `Make it ${as}: they still owe` : `Make it ${as}`}
        </Button>
        <Button variant="ghost" className="w-fit" onClick={onCancel}>
          Keep it a Payback
        </Button>
      </div>
    </div>
  );
}

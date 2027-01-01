"use client";

import { useCallback, useMemo, useState } from "react";

import { Term } from "@/components/info-tip";
import { Unlink } from "@/components/links/unlink";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { PaidBackFor, type Asked } from "@/components/money-in/paid-back-for";
import { RestOfPayment } from "@/components/money-in/rest-of-payment";
import { keepAsIncome } from "@/lib/labels/waiting-words";
import { WhoIsThis, type Sender, type SenderHow } from "@/components/money-in/who-is-this";
import { purchasesWithDrafts, type Purchase } from "@/lib/labels/lists";
import type { OpenBalance, RowSheet } from "@/lib/labels/sheets";
import { draftedRows, draftedShareHref, firstName, plannedState } from "@/lib/tab/review";
import { useSittingOrder } from "@/lib/tab/faces";
import { useTabView } from "@/lib/tab/store";
import { formatCents } from "@/lib/money";
import { useNow } from "@/lib/use-now";

import { SheetLink } from "./sheet-link";

import { LooseCard, SaveBar, Section } from "./parts";
import { SaveNotice, useSave } from "./use-change";

type ShareRef = RowSheet["linkedTo"][number]["share"];

const keyOf = (share: ShareRef) => JSON.stringify(share);

/**
 * The Link sheet, on money that came in: what it's linked to (Unlink each),
 * and for what isn't linked yet, the same flow as the money-in card: "What
 * did Sean pay you back for?" over every purchase (`PaidBackFor`), or not a
 * payback (it becomes Income), or a refund (Refund of which charge, its own sheet). What's left once Save is done
 * (after its links and your picks) is said and chosen in one place, the footer next to Save (`RestOfPayment`):
 * left on the payment, or counted as income.
 */
export function LinkSheet({
  sheet,
  sentAs,
  isName,
  match,
  balances,
  people: listed,
  purchases,
  owed,
}: {
  sheet: RowSheet;
  /** The sender as the row names them, and whether that's a person's name (`party`) or the bank's own words. */
  sentAs: string;
  isName: boolean;
  /** Who Tab knows them to be, and how (`senderMatch`). */
  match: { person: string; how: SenderHow } | null;
  balances: OpenBalance[];
  people: { id: string; name: string }[];
  /** Every purchase it could have paid for, as saved (`purchasesFor`, on the server over your whole history). */
  purchases: Purchase[];
  /** What each person owes you today (`owedToYou`, over your whole history): the footer's "After Save, Sam owes you". */
  owed: Record<string, number>;
}) {
  // What the rest of the payment is, chosen in the footer (`RestOfPayment`) and saved with Save: as saved, to start.
  const [restIsIncome, setRestIsIncome] = useState(sheet.restIsIncome);
  // Save is never greyed out: pressed before the picks add up, it says what's missing (DESIGN.md).
  const [tried, setTried] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const onAsked = useCallback((a: Asked) => setAsked(a), []);
  const { busy, notice, save, undo } = useSave();
  const paymentRowId = sheet.row.id;
  // The server's split order as To review's sitting froze the faces: the same order as the money-in card's.
  const people = useSittingOrder(listed);
  // Who is this? Saving the payback with it teaches Tab the name.
  const [sender, setSender] = useState<Sender | null>(match ? { person: match.person } : null);
  const how = match && sender && "person" in sender && sender.person === match.person ? match.how : null;

  // A save brings a new sheet from the server: start again from it (the flow below starts fresh with its key).
  const sheetKey = JSON.stringify(sheet);
  const [seen, setSeen] = useState(sheetKey);
  if (seen !== sheetKey) {
    setSeen(sheetKey);
    setRestIsIncome(sheet.restIsIncome);
    setTried(false);
    setSender(match ? { person: match.person } : null);
  }

  const left = sheet.left ?? 0;
  const picked = asked?.picked ?? false;
  // What's left once Save is done, after what you ticked: the footer asks what it is. With nothing ticked, the
  // whole of what's left is kept as income by "Keep it" above instead: one control for it at a time.
  const rest = picked ? (asked?.short ?? 0) : 0;
  const ready = asked && "change" in asked ? asked : null;
  // What they owe you today (`owedToYou`, over your whole history) and after Save: less only what the picks pay of what
  // they already owe (a purchase they weren't on adds as much as it pays). Someone new owes nothing yet: no line.
  const senderId = sender && "person" in sender ? sender.person : null;
  const senderName = senderId ? people.find((p) => p.id === senderId)?.name : undefined;
  const owesNow = senderId ? (owed[senderId] ?? 0) : 0;
  const owes = senderId && senderName ? { first: firstName(senderName), now: owesNow, after: owesNow - (asked?.paysOwed ?? 0) } : null;
  // "Keep it": none of what's left paid anything back, so it all counts as income (its links stay). Only money in
  // that's still a payback with something to keep, and only while nothing is ticked (then the footer asks instead).
  const keep = left > 0 && !picked && sheet.row.type === "Payback" && !sheet.restIsIncome;
  // Saves what the list says as of every change so far, even a tick a moment ago (`useNow`).
  const onSave = useNow(() => {
    setTried(true);
    if (ready) void save(ready.change, ready.words);
  });

  if (sheet.row.amount <= 0) {
    return (
      <p className="rounded-xl border bg-card p-4 text-muted-foreground">
        Only money that came in can be linked.{" "}
        <SheetLink href={`/activity/${paymentRowId}/split`} className="hit font-medium text-link">
          Split this instead
        </SheetLink>
      </p>
    );
  }

  // What came loose stays in view whatever this row is now, with where to relink it.
  const flags = sheet.loose.map((item) => (
    <LooseCard key={item.key} item={item} onHandled={(flag) => {
      if (flag.handled) void save(flag.handled, "Marked handled", { undo: !flag.dropped });
    }} />
  ));
  if (sheet.refundOf || sheet.row.type === "Refund") {
    // A refund lowers its charge (and everyone's share of it); it isn't someone paying you back.
    return (
      <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
        {flags}
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">
          This is a refund: it lowers its charge, and everyone&apos;s share of it, so it can&apos;t pay anyone back.
          {sheet.refundOf && (
            <>
              {" "}
              <SheetLink href={`/activity/${sheet.refundOf}/split`} className="hit font-medium text-link">
                See the charge
              </SheetLink>
            </>
          )}
        </p>
        <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      </fieldset>
    );
  }
  if (sheet.row.type === "Transfer" && !sheet.canPayBack) {
    // A transfer (often one side of the same money seen twice) can't pay anyone back: the write path refuses its links.
    return (
      <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
        {flags}
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">
          This is a <Term name="transfer" label="transfer" />, money between your accounts, so it can&apos;t pay anyone back. Change its type on the row to link
          it.
        </p>
        <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      </fieldset>
    );
  }

  return (
    // Still while a save is on its way back, so no edit is lost when the saved sheet arrives.
    <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
      {flags}

      {sheet.linkedTo.length > 0 && (
        <Section title="Linked to">
          <ul className="divide-y border-y">
            {sheet.linkedTo.map((l) => (
              <li key={keyOf(l.share)} data-testid="linked" className="flex min-h-14 flex-wrap items-center gap-x-3 py-2">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{l.what}</span>
                  <span className="truncate text-caption text-muted-foreground">{l.name}&apos;s share</span>
                </div>
                <Money cents={l.amount} className="font-medium" />
                <Unlink paymentRowId={paymentRowId} share={l.share} made={l.made} who={l.name} purchase={l.what} amount={formatCents(l.amount)} save={save} busy={busy} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {left <= 0 ? (
        <p className="rounded-xl border bg-card p-4 text-muted-foreground">Every dollar of this is linked.</p>
      ) : (
        <div className="flex flex-col gap-4">
        <WhoIsThis sentAs={sentAs} isName={isName} people={people} sender={sender} how={how} onChange={setSender} />
        {keep && (
          <div data-testid="keep-it" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-4">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">Keep it: count the {formatCents(left)} as income</span>
              <span className="text-caption text-muted-foreground">
                Not paying anything back.{owes ? ` ${owes.first} would still owe you ${formatCents(owes.now)}.` : ""}
              </span>
            </span>
            <Button
              variant="secondary"
              onClick={() => void save(keepAsIncome({ id: paymentRowId, amount: sheet.row.amount }, left), `Kept ${formatCents(left)} as income`)}
            >
              Keep it
            </Button>
          </div>
        )}
        <PlannedPaidBackFor
          key={sheetKey}
          heading={false}
          payment={{ id: paymentRowId, name: sheet.row.name, left, date: sheet.row.date }}
          sender={sender}
          balances={balances}
          people={people}
          onAsked={onAsked}
          restIsIncome={restIsIncome}
          saved={purchases}
        />
        </div>
      )}

      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />

      {/* Another type for the whole payment takes its links off: that's asked on its own screen, which says what happens to them. */}
      {left > 0 && sheet.linkedTo.length === 0 && (sheet.row.types.includes("Transfer") || sheet.row.types.includes("Refund")) && (
        <div className="flex flex-wrap gap-2">
          {/* Only what this row can be (`typesFor`): a payment you added is never a transfer or a refund. */}
          {sheet.row.types.includes("Transfer") && (
            <Button variant="secondary" onClick={() => void save({ kind: "setType", rowId: paymentRowId, type: "Transfer" }, "A transfer between your accounts")}>
              Transfer
            </Button>
          )}
          {/* "Refund of which charge?" is one list, on its own sheet, wherever you start. */}
          {sheet.row.types.includes("Refund") && (
            <Button asChild variant="secondary">
              <SheetLink href={`/activity/${paymentRowId}/refund?back=${encodeURIComponent(`/activity/${paymentRowId}/link`)}`}>Refund</SheetLink>
            </Button>
          )}
        </div>
      )}

      {left > 0 && (
        <SaveBar
          action={
            <Button onClick={onSave} disabled={busy}>
              Save
            </Button>
          }
        >
          <RestOfPayment
            status={ready ?? { problem: asked && "problem" in asked ? asked.problem : "" }}
            tried={tried}
            owes={owes}
            rest={rest}
            restIsIncome={restIsIncome}
            onRestIsIncome={(on) => {
              setTried(false);
              setRestIsIncome(on);
            }}
          />
        </SaveBar>
      )}
    </fieldset>
  );
}

/**
 * "What did Sam pay you back for?" on the Link sheet, over every purchase with To review's drafts on top: a share
 * only drafted there shows, marked, and picking it says it isn't confirmed yet, with "Open in To review" (this
 * payment's card while it has one, else the card whose draft makes the share), never a link to a share that doesn't
 * exist. A saved share a draft would change shows as saved, and links as saved.
 */
function PlannedPaidBackFor({ saved, ...props }: Omit<React.ComponentProps<typeof PaidBackFor>, "purchases" | "inQueue" | "reviewHref"> & { saved: Purchase[] }) {
  const tab = useTabView();
  const paymentId = props.payment.id;
  // What's owed is what's saved; a share only drafted shows too, marked, never linkable here: the drafts are laid on
  // the rows they touch, read from this screen's slice with them planned in.
  const purchases = useMemo(() => purchasesWithDrafts(saved, tab.state, plannedState(tab, paymentId), draftedRows(tab)), [saved, tab, paymentId]);
  return (
    <PaidBackFor
      {...props}
      purchases={purchases}
      inQueue={false}
      reviewHref={(purchaseId, person) => draftedShareHref(tab, paymentId, { rowId: purchaseId, person })}
    />
  );
}

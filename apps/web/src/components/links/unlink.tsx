"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { ShareRef } from "@tab/ledger";
import type { Change } from "@/lib/labels/changes";

/** What an Unlink saves: through the screen's own save (the row screen's notice, a sheet's, a person's page). */
export type SaveUnlink = (change: Change, words: string) => Promise<unknown>;

/**
 * One link's Unlink, right where the link is listed (a payment's "Linked to", a purchase's share, a person's page,
 * the Link and share sheets). A plain link comes off at once, with Undo. A link that made its share ("What did Sam
 * pay you back for?" put Sam on the purchase, recorded on the share: `made`) asks one question first, with two
 * answers: Sam wasn't in it (unlink and take Sam off it, one change), or just unlink (Sam still owes the share).
 * Either is one change with one Undo; Cancel changes nothing.
 */
export function Unlink({
  paymentRowId,
  share,
  made,
  who,
  purchase,
  amount,
  save,
  busy = false,
}: {
  paymentRowId: string;
  share: ShareRef;
  /** The link made the share it pays (`Share.madeBy` is this payment). */
  made: boolean;
  /** Whose share: "Sam Park". */
  who: string;
  /** The purchase, in a few words: "Pietro's Pizzeria". */
  purchase: string;
  /** What the link holds, for the words: "$20.00". */
  amount: string;
  save: SaveUnlink;
  busy?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const first = who.split(" ")[0] || who;
  const unlink = (takeShare: boolean) => {
    setAsking(false);
    const change: Change = { kind: "unlink", paymentRowId, share, ...(takeShare ? { takeShare: true } : {}) };
    void save(change, takeShare ? `Unlinked, and ${first} is off ${purchase}` : `Unlinked ${who}'s ${amount}`);
  };
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 text-link"
        aria-expanded={made ? asking : undefined}
        aria-label={`Unlink ${who}'s ${amount} on ${purchase}`}
        disabled={busy}
        onClick={() => (made ? setAsking((a) => !a) : unlink(false))}
      >
        Unlink
      </Button>
      {made && asking && (
        <div role="group" aria-label={`Was ${first} in ${purchase}?`} data-testid="unlink-question" className="basis-full">
          <div className="mt-1 flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <p>
              This payment put <span className="font-medium">{first}</span> on <span className="font-medium">{purchase}</span>. Was {first} in it?
            </p>
            <div className="flex flex-col gap-2">
              <Button className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left" disabled={busy} onClick={() => unlink(true)}>
                {first} wasn&apos;t in this: remove {first} from {purchase} too
              </Button>
              <Button variant="secondary" className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left" disabled={busy} onClick={() => unlink(false)}>
                Just unlink: {first} still owes {amount}
              </Button>
              <Button variant="ghost" className="w-fit" onClick={() => setAsking(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

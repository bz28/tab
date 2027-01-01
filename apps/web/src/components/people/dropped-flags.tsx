"use client";

import { LooseCard } from "@/components/sheets/parts";
import { SaveNotice, useSave } from "@/components/sheets/use-change";
import type { LooseLine } from "@/lib/labels/sheets";

/**
 * A person's paybacks through a row the bank dropped: they count nowhere now (the card above already leaves them
 * out), each with where to relink it, and "It's handled" to take it off.
 */
export function DroppedFlags({ flags, back }: { flags: LooseLine[]; back: string }) {
  const { busy, notice, save, undo } = useSave();
  return (
    <section aria-label="Paybacks through what the bank dropped" className="flex flex-col gap-2">
      <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-2">
        {flags.map((item) => (
          <LooseCard
            key={item.words}
            item={item}
            back={back}
            onHandled={(flag) => {
              if (flag.handled) void save(flag.handled, "Marked handled", { undo: !flag.dropped });
            }}
          />
        ))}
      </fieldset>
      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
    </section>
  );
}

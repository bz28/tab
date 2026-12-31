"use client";

import { Plus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Sheet } from "@/components/sheet";
import { AmountInput } from "@/components/sheets/parts";
import { SaveNotice, useSave } from "@/components/sheets/use-change";
import { Button } from "@/components/ui/button";
import { formatCents, parseCents } from "@/lib/money";

/**
 * People's + Add person: a name, and if you like, what they already owe you
 * from before Tab (a starting balance), saved as one change with Undo. The
 * same `createPerson` the money-in card uses for someone new. Also says when
 * someone was just removed from their page, with Undo.
 */
export function AddPerson({ beforeTab }: { beforeTab: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { busy, notice, save, undo } = useSave();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [owes, setOwes] = useState("");
  const [problem, setProblem] = useState("");
  const removed = params.get("removed");
  const removedUndo = params.get("undo");
  const [dismissed, setDismissed] = useState(false);

  const add = async () => {
    setProblem("");
    const amount = owes.trim() ? parseCents(owes) : null;
    if (owes.trim() && (amount === null || amount <= 0)) return setProblem("Type what they owe you, or leave it empty");
    const who = name.trim();
    const result = await save(
      { kind: "createPerson", name: who, ...(amount ? { owes: { amount, date: beforeTab } } : {}) },
      amount ? `Added ${who}, who owes you ${formatCents(amount)}` : `Added ${who}`,
      // Why it couldn't shows here in the sheet, once.
      { errorHere: true },
    );
    if (result.ok) {
      setOpen(false);
      setName("");
      setOwes("");
    } else setProblem(result.error);
  };

  return (
    <div className="flex flex-col gap-3">
      <Button variant="secondary" className="self-start" onClick={() => setOpen(true)} disabled={busy}>
        <Plus aria-hidden />
        Add person
      </Button>
      {removed && !dismissed && !notice ? (
        <SaveNotice
          notice={{ text: `Removed ${removed}`, ...(removedUndo ? { undo: removedUndo } : {}) }}
          onUndo={(id) => {
            setDismissed(true);
            void undo(id).then(() => router.replace("/people"));
          }}
        />
      ) : (
        <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      )}
      <Sheet open={open} onOpenChange={setOpen} title="Add person" description="Someone you split with, or who owes you from before Tab.">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label className="flex flex-col gap-1.5 text-caption text-muted-foreground">
            Name
            <input
              aria-label="Name"
              value={name}
              maxLength={40}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
              className="tap h-11 w-full rounded-lg border border-input bg-card px-3 text-foreground outline-none focus:border-primary focus:ring-[3px] focus:ring-ring"
            />
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="flex flex-col">
              They already owe you
              <span className="text-caption text-muted-foreground">Optional: from before Tab</span>
            </span>
            <AmountInput label="They already owe you" value={owes} onChange={setOwes} />
          </label>
          {problem && (
            <p role="alert" className="text-caption font-medium text-destructive">
              {problem}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            Add {name.trim() || "them"}
          </Button>
        </form>
      </Sheet>
    </div>
  );
}

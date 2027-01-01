"use client";

import { evenShares, ME, type PersonId } from "@tab/ledger";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { CategoryPicker } from "@/components/activity/category-picker";
import { Term } from "@/components/info-tip";
import { inputClass, Sheet } from "@/components/sheet";
import { AmountInput, Segments } from "@/components/sheets/parts";
import { SplitFaces, useAddPerson } from "@/components/split/split-faces";
import { Button } from "@/components/ui/button";
import type { AddedRow } from "@/lib/labels/state";
import { centsInput, parseCents } from "@/lib/money";
import { useFaceOrder } from "@/lib/tab/faces";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { useToday } from "@/lib/tab/today";
import { addedRowHref } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/**
 * "+ Add": a payment your bank won't show (cash, or another way), so you can
 * split it and link paybacks to it. Saved, it opens on its own screen, ready
 * to split. On Activity, and beside Home's title on a laptop.
 */
export function AddRowButton({ className, label = "Add" }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className={className} data-testid="add-row">
        <Plus aria-hidden />
        {label}
      </Button>
      {open && <AddedRowSheet open onOpenChange={setOpen} />}
    </>
  );
}

/**
 * Add a payment, or change one you added (`editing`): which way the money
 * went, how much, the day, what it was, how it was paid (Cash or your own
 * words), and for a new purchase its category and who it was for (the
 * review card's faces, split evenly with you). Every save is one change
 * through the write path, with Undo on the row's screen.
 */
export function AddedRowSheet({
  open,
  onOpenChange,
  editing,
  from,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: { rowId: string; value: AddedRow };
  /** A new payment filled in from one you had (a deleted one you add again). */
  from?: AddedRow;
}) {
  const store = useTabStore();
  const tab = useTabView();
  const addPerson = useAddPerson();
  const router = useRouter();
  // Today in New York, as the server read it for every screen: the newest day a payment can be.
  const day = useToday();
  const start = editing?.value ?? from;
  const [out, setOut] = useState(start ? start.amount < 0 : true);
  const [amount, setAmount] = useState(start ? centsInput(start.amount) : "");
  const [date, setDate] = useState(start?.date ?? day);
  const [name, setName] = useState(start?.name ?? "");
  const [way, setWay] = useState<"cash" | "other">(start && start.how !== "Cash" ? "other" : "cash");
  const [how, setHow] = useState(start && start.how !== "Cash" ? start.how : "");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  // Who it was for besides you (a new purchase only): faces as on the review card, split evenly.
  const [people, setPeople] = useState<PersonId[]>([]);
  // The faces in their one order (most split with first), as on every card and sheet.
  const everyone = useFaceOrder(tab.state.ledger.people.filter((p) => p.id !== ME));
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const cents = parseCents(amount);
    if (cents === null || cents <= 0) return setProblem("Type how much it was");
    if (!name.trim()) return setProblem("Say what it was");
    if (way === "other" && !how.trim()) return setProblem(out ? "Say how you paid" : "Say how you got it");
    const fields = { amount: out ? -cents : cents, date, name: name.trim(), how: way === "cash" ? "Cash" : how.trim() };
    setBusy(true);
    setProblem("");
    const result = editing
      ? await store.change({ kind: "editRow", rowId: editing.rowId, ...fields })
      : await store.change({ kind: "addRow", ...fields, ...(out && categoryId ? { categoryId } : {}), ...(out && people.length ? { people } : {}) });
    setBusy(false);
    if (!result.ok) return setProblem(result.error);
    onOpenChange(false);
    // A new row opens on its own screen, saying Added, with Undo. (An edit is the row's next version: the screen
    // you're on follows it there by itself, `RowGone`.)
    if (result.entry && !editing) router.push(addedRowHref(result.entry.entityId, result.entry.id, "added"));
  };

  // The shares under the faces: the amount typed so far, split evenly the way the save will (`evenShares`).
  const typed = parseCents(amount) ?? 0;
  const even = evenShares(-typed, [ME, ...people]);
  const shareOf = (id: PersonId) => (even.ok ? Math.abs(even.value.find((s) => s.person === id)?.amount ?? 0) : 0);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "Change this payment" : "Add a payment"}
      description={editing ? "Only payments you added can be changed." : "For money your bank won't show, like cash. Card, bank and Venmo payments come in on their own."}
    >
      <form
        className="flex flex-col gap-4"
        // What was wrong goes once you type again: it never sits beside a field you've fixed.
        onChange={() => setProblem("")}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Segments
          label="Which way"
          value={out ? "out" : "in"}
          onChange={(v) => {
            setOut(v === "out");
            setProblem("");
          }}
          options={[
            { value: "out", label: "Money out" },
            { value: "in", label: "Money in" },
          ]}
        />
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5 text-caption font-medium text-muted-foreground">
            Amount
            <AmountInput label="Amount" value={amount} onChange={setAmount} />
          </label>
          <label className="flex min-w-36 flex-1 flex-col gap-1.5 text-caption font-medium text-muted-foreground">
            Date
            <input type="date" aria-label="Date" value={date} max={day} required onChange={(e) => setDate(e.target.value)} className={cn(inputClass, "text-foreground")} />
          </label>
        </div>
        <label className="flex flex-col gap-1.5 text-caption font-medium text-muted-foreground">
          What it was
          <input
            aria-label="What it was"
            value={name}
            maxLength={60}
            placeholder={out ? "Dinner at Lupa" : "Sold my old bike"}
            onChange={(e) => setName(e.target.value)}
            className={cn(inputClass, "text-foreground")}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-muted-foreground">{out ? "How you paid" : "How you got it"}</span>
          <Segments
            label={out ? "How you paid" : "How you got it"}
            value={way}
            onChange={setWay}
            options={[
              { value: "cash", label: "Cash" },
              { value: "other", label: "Other" },
            ]}
          />
          {way === "other" && (
            <input
              aria-label={out ? "How you paid, in your words" : "How you got it, in your words"}
              value={how}
              maxLength={40}
              placeholder="Apple Cash, a check…"
              onChange={(e) => setHow(e.target.value)}
              className={cn(inputClass, "text-foreground")}
            />
          )}
        </div>
        {out && !editing && (
          <div className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-muted-foreground">Category (optional)</span>
            <CategoryPicker value={categoryId} onPick={setCategoryId} />
          </div>
        )}
        {out && !editing && (
          <SplitFaces
            heading={<h3 className="text-caption font-medium text-muted-foreground">Who was this for?</h3>}
            people={everyone}
            selected={people}
            onToggle={(id) => setPeople((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}
            onAddNew={addPerson}
            amountOf={shareOf}
          />
        )}
        <p data-testid="added-row-counts" className="text-caption text-muted-foreground">
          {out ? (
            <>
              {way === "cash" ? "Cash came out of your bank earlier (an ATM)" : "This money counted when it left your bank"}, so this doesn&apos;t add to{" "}
              <Term name="yourSpend" label="your spend" /> again. Split it to track who owes you.
            </>
          ) : (
            <>Link it to what someone owes you, or call it income.</>
          )}
        </p>
        {problem && (
          <p role="alert" data-testid="sheet-problem" className="text-caption font-medium text-destructive">
            {problem}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {editing ? "Save" : "Add it"}
        </Button>
      </form>
    </Sheet>
  );
}

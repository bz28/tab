"use client";

import { ChevronRight, Plus, X } from "lucide-react";
import { useState } from "react";

import { InfoTip, Term } from "@/components/info-tip";
import { Avatar } from "@/components/avatar";
import { HeroMoney, Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import type { Change } from "@/lib/labels/changes";
import type { RowSheet, ShareLine } from "@/lib/labels/sheets";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { SheetLink } from "./sheet-link";

import { AmountInput, LooseCard, SaveBar, Section, Segments } from "./parts";
import { SaveNotice, usePreview, useSave } from "./use-change";

const ME = "me";

type Mode = "even" | "custom" | "justMe" | "notMine";

/** The draft: what you're changing the split to. `remove` is "take this person out", spread the plan's way. */
type Draft =
  | { kind: "remove"; person: string }
  | { kind: "edit"; mode: Mode; members: string[]; amounts: Record<string, string> };

export interface PersonOption {
  id: string;
  name: string;
}

function modeOf(sheet: RowSheet): Mode {
  const people = sheet.shares.map((s) => s.person);
  if (people.length === 1 && people[0] === ME) return "justMe";
  if (!people.includes(ME)) return "notMine";
  return sheet.mode;
}

function savedDraft(sheet: RowSheet): Draft {
  return {
    kind: "edit",
    mode: modeOf(sheet),
    members: sheet.shares.map((s) => s.person),
    amounts: Object.fromEntries(sheet.shares.map((s) => [s.person, centsInput(s.amount)])),
  };
}

/** The change a draft asks for, or why it can't be asked yet. */
function changeOf(sheet: RowSheet, draft: Draft, names: Record<string, string>): Change | string {
  const rowId = sheet.row.id;
  if (draft.kind === "remove") return { kind: "removePerson", rowId, person: draft.person };
  const others = draft.members.filter((p) => p !== ME);
  switch (draft.mode) {
    case "justMe":
      return { kind: "justMe", rowId };
    case "notMine":
      return others.length ? { kind: "notMine", rowId, people: others } : "Add who it was for";
    case "even":
      return others.length ? { kind: "splitEven", rowId, people: [ME, ...others] } : { kind: "justMe", rowId };
    case "custom": {
      const shares = [];
      for (const person of draft.members) {
        const cents = parseCents(draft.amounts[person] ?? "");
        if (cents === null) return `Type an amount for ${names[person] ?? "everyone"}`;
        // A share has its row's sign: money out is negative.
        shares.push({ person, amount: sheet.row.amount < 0 ? -cents : cents });
      }
      return { kind: "splitCustom", rowId, shares };
    }
  }
}

/**
 * The Split sheet: who's in a row and how it's split. Even (to the cent),
 * custom amounts (Save waits until they add up and shows the gap), just me,
 * or not mine. Removing someone spreads their share across everyone left, you
 * included, in proportion; a payback that paid their share comes loose and
 * is flagged. Every amount shown comes from the server's preview.
 */
export function SplitSheet({ sheet, people }: { sheet: RowSheet; people: PersonOption[] }) {
  const [draft, setDraft] = useState<Draft>(() => savedDraft(sheet));
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const { busy, notice, save, undo } = useSave();
  // After a save the server sends the new split; start the next draft from it.
  // (By content: a save elsewhere, like adding someone new, leaves the draft alone.)
  const sheetKey = JSON.stringify(sheet);
  const [seen, setSeen] = useState(sheetKey);
  if (seen !== sheetKey) {
    setSeen(sheetKey);
    setDraft(savedDraft(sheet));
  }
  const names: Record<string, string> = { [ME]: "You", ...Object.fromEntries(people.map((p) => [p.id, p.name])) };

  const asked = changeOf(sheet, draft, names);
  const { preview, checking } = usePreview(typeof asked === "string" ? null : asked, sheetKey);
  const shown: RowSheet = preview?.ok && preview.sheet ? preview.sheet : sheet;
  const savedPeople = new Set(sheet.shares.map((s) => s.person));

  // The lines to show: in a removal, the split it would leave; otherwise the draft's people.
  const members = draft.kind === "remove" ? shown.shares.map((s) => s.person) : draft.members;
  const mode = draft.kind === "remove" ? modeOf(shown) : draft.mode;
  const lineOf = (person: string): ShareLine | undefined => shown.shares.find((s) => s.person === person);

  /** Edits start from what's on screen (after a removal, the split it leaves). */
  const editing = (): Extract<Draft, { kind: "edit" }> =>
    draft.kind === "edit"
      ? draft
      : {
          kind: "edit",
          mode,
          members,
          amounts: Object.fromEntries(shown.shares.map((s) => [s.person, centsInput(s.amount)])),
        };
  // Unchanged from what's saved: the same change asked ("60" and "60.00" are the same amount).
  const pristine = JSON.stringify(changeOf(sheet, draft, {})) === JSON.stringify(changeOf(sheet, savedDraft(sheet), {}));

  const setMode = (next: Mode) => {
    const base = editing();
    const withMe = next === "notMine" ? base.members.filter((p) => p !== ME) : base.members.includes(ME) ? base.members : [ME, ...base.members];
    setDraft({ ...base, mode: next, members: next === "justMe" ? [ME] : withMe });
  };
  const remove = (person: string) => {
    // From the saved split, removing someone is the plan's rule: their share spreads across everyone left.
    if (pristine && savedPeople.has(person) && mode !== "notMine") return setDraft({ kind: "remove", person });
    const base = editing();
    const left = base.members.filter((p) => p !== person);
    setDraft({ ...base, members: left, mode: base.mode === "custom" || left.some((p) => p !== ME) ? base.mode : "justMe" });
  };
  const add = (person: string) => {
    const base = editing();
    setAdding(false);
    if (base.members.includes(person)) return;
    const mode = base.mode === "justMe" ? "even" : base.mode;
    setDraft({ ...base, mode, members: [...base.members, person], amounts: { ...base.amounts, [person]: base.amounts[person] ?? "" } });
  };
  const setAmount = (person: string, text: string) => {
    const base = editing();
    setDraft({ ...base, amounts: { ...base.amounts, [person]: text } });
  };
  const createPerson = async () => {
    const result = await save({ kind: "createPerson", name: newName }, `Added ${newName.trim()}`);
    const slot = result?.ok ? result.entry?.patches[0]?.slot : undefined;
    if (slot?.k === "person") {
      setNewName("");
      add(slot.id);
    }
  };

  const error = typeof asked === "string" ? asked : preview && !preview.ok ? preview.error : null;
  const canSave = !busy && !checking && !error && !!preview?.ok && preview.changed && typeof asked !== "string";
  const onSave = () => {
    if (typeof asked === "string") return;
    const words = asked.kind === "removePerson" ? `Removed ${names[asked.person] ?? "them"}` : "Split saved";
    // The server sends the saved split back (router.refresh), and the next draft starts from it.
    void save(asked, words);
  };


  const flags = sheet.loose.map((item) => <LooseCard key={item.words} item={item} back={`/activity/${sheet.row.id}/split`} onHandled={(flag) => void save({ kind: "dismissLoose", rowId: flag.rowId, item: flag.item }, "Marked handled")} />);
  // Rows with nothing to split say why; what came loose stays in view either way.
  const why = sheet.refundOf ? (
    <p className="rounded-xl border bg-card p-4 text-muted-foreground">
      A refund is split the way its charge is.{" "}
      <SheetLink href={`/activity/${sheet.refundOf}/split`} className="font-medium text-link">
        Split the charge instead
      </SheetLink>
    </p>
  ) : sheet.row.type === "Transfer" ? (
    <p data-testid="split-transfer" className="rounded-xl border bg-card p-4 text-muted-foreground">
      This is a transfer, money between your accounts, so there&apos;s nothing to split. Change its type on the row first.
    </p>
  ) : sheet.row.amount > 0 ? (
    <p className="rounded-xl border bg-card p-4 text-muted-foreground">
      This is money in, so there&apos;s nothing to split.{" "}
      <SheetLink href={`/activity/${sheet.row.id}/link`} className="font-medium text-link">
        Link it to what people owe
      </SheetLink>
    </p>
  ) : null;
  if (why) {
    return (
      <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
        {flags}
        {why}
        <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />
      </fieldset>
    );
  }

  const notIn = people.filter((p) => !members.includes(p.id));
  const coming = preview?.ok && preview.sheet ? preview.sheet.loose.filter((l) => !sheet.loose.some((s) => s.words === l.words)) : [];

  return (
    // Still while a save is on its way back, so no edit is lost when the saved sheet arrives.
    <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-6">
      {flags}

      <Faces
        everyone={[{ id: ME, name: "You" }, ...people]}
        members={members}
        amountOf={(person) => lineOf(person)?.amount}
        onToggle={(person) => {
          if (person === ME) return setMode(members.includes(ME) ? "notMine" : mode === "notMine" ? "even" : mode);
          return members.includes(person) ? remove(person) : add(person);
        }}
      />

      <Segments
        label="How it's split"
        value={mode}
        onChange={setMode}
        options={[
          { value: "even", label: "Even" },
          { value: "custom", label: "Custom" },
          { value: "justMe", label: "Just me" },
          { value: "notMine", label: "Not mine" },
        ]}
      />

      <div className="flex items-end justify-between gap-3">
        <span className="flex flex-col gap-0.5 text-caption text-muted-foreground">
          Your share
          <span>
            Others owe on this <Money cents={shown.owedOnRow} className="font-medium text-foreground" />{" "}
            <InfoTip name="owedToYou" />
          </span>
        </span>
        <span className="flex flex-col items-end">
          <HeroMoney cents={shown.yourShare} className="text-[2.5rem]" />
          <Term name="yourSpend" label="your spend" className="text-caption text-muted-foreground" />
        </span>
      </div>

      <Section title={mode === "notMine" ? "Who it was for" : "Who's in it"}>
        <ul className="divide-y border-y">
          {members.map((person) => {
            const line = lineOf(person);
            const saved = sheet.shares.find((s) => s.person === person);
            return (
              <li key={person} data-testid="split-line" data-person={person} className="flex min-h-14 items-center gap-3 py-2">
                <Avatar name={names[person] ?? ""} me={person === ME} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col">
                  {saved && person !== ME ? (
                    <SheetLink href={`/activity/${sheet.row.id}/share/${person}`} className="hit flex min-w-0 items-center gap-1 font-medium">
                      <span className="truncate">{names[person]}</span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </SheetLink>
                  ) : (
                    <span className="truncate font-medium">{names[person]}</span>
                  )}
                  <span className="text-caption text-muted-foreground">{status(person, line)}</span>
                </div>
                {mode === "custom" && draft.kind === "edit" ? (
                  <AmountInput label={`${names[person]}'s share`} value={draft.amounts[person] ?? ""} onChange={(t) => setAmount(person, t)} />
                ) : (
                  <Money cents={line?.amount ?? 0} className={cn("font-medium", !line && "text-muted-foreground")} />
                )}
                {person !== ME && (
                  <Button variant="ghost" size="icon" aria-label={`Remove ${names[person]}`} onClick={() => remove(person)}>
                    <X aria-hidden />
                  </Button>
                )}
              </li>
            );
          })}
          {mode !== "justMe" && (
            <li className="flex flex-col gap-2 py-2">
              {!adding ? (
                <Button variant="ghost" className="-ml-3 w-fit text-link" onClick={() => setAdding(true)}>
                  <Plus aria-hidden />
                  Add someone
                </Button>
              ) : (
                <div className="flex flex-col gap-2 py-1">
                  <div className="flex flex-wrap gap-2">
                    {notIn.map((p) => (
                      <Button key={p.id} variant="outline" size="sm" onClick={() => add(p.id)}>
                        {p.name}
                      </Button>
                    ))}
                  </div>
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void createPerson();
                    }}
                  >
                    <input
                      aria-label="New person's name"
                      placeholder="Someone new"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="tap h-10 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring"
                    />
                    <Button type="submit" variant="secondary" disabled={!newName.trim() || busy}>
                      Add
                    </Button>
                  </form>
                </div>
              )}
            </li>
          )}
        </ul>
        {draft.kind === "remove" && (
          <p className="px-1 text-caption text-muted-foreground">
            {names[draft.person]}&apos;s share spreads across everyone left, you included, in proportion.
          </p>
        )}
      </Section>

      {coming.map((item) => (
        <p key={item.words} className="rounded-xl bg-attention-soft p-3 text-caption text-attention">
          When you save: {item.words}. You can relink it after.
        </p>
      ))}

      <SaveNotice notice={notice} onUndo={(id) => void undo(id)} />

      <SaveBar
        action={
          <Button onClick={onSave} disabled={!canSave}>
            Save
          </Button>
        }
      >
        {error ? (
          <span data-testid="split-problem" className="font-medium text-destructive">
            {error}
          </span>
        ) : checking ? (
          <span className="text-muted-foreground">Checking…</span>
        ) : preview?.ok && !preview.changed ? (
          <span className="text-muted-foreground">No changes</span>
        ) : (
          <span>
            Adds up to <Money cents={Math.abs(sheet.row.amount)} />
          </span>
        )}
      </SaveBar>
    </fieldset>
  );
}

function status(person: string, line: ShareLine | undefined): string {
  if (!line) return "not in it yet";
  if (person === ME) return "your share";
  if (line.owed === 0) return "owes nothing";
  if (line.open === 0) return "settled";
  return line.settled.length ? `owes ${formatCents(line.open)} more` : `owes ${formatCents(line.open)}`;
}

/**
 * "Who was this for?": everyone as a face. Tap one to put them in (an even
 * split by default) or take them out; under each, their share or "not in".
 * The lines below have the details (custom amounts, what each still owes).
 */
function Faces({
  everyone,
  members,
  amountOf,
  onToggle,
}: {
  everyone: PersonOption[];
  members: string[];
  amountOf: (person: string) => number | undefined;
  onToggle: (person: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="hero text-[1.875rem] leading-tight">Who was this for?</h2>
      <ul className="grid grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-5">
        {everyone.map((p) => {
          const on = members.includes(p.id);
          const amount = amountOf(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${p.name}: ${on ? "in it" : "not in it"}`}
                onClick={() => onToggle(p.id)}
                className="press flex w-full flex-col items-center gap-1 rounded-xl py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
              >
                <Avatar
                  name={p.name}
                  me={p.id === ME}
                  muted={!on}
                  size="lg"
                  className={cn(on && "ring-2 ring-positive ring-offset-[3px] ring-offset-background")}
                />
                <span className="max-w-full truncate text-caption font-semibold">{p.name.split(" ")[0]}</span>
                <span className="text-[0.75rem] text-muted-foreground tabular-nums">
                  {on && amount !== undefined ? <Money cents={Math.abs(amount)} /> : on ? "…" : "not in"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

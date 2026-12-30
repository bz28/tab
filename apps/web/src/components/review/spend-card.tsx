"use client";

import * as Popover from "@radix-ui/react-popover";
import { evenShares, ME, type PersonId, type SplitSuggestion } from "@tab/ledger";
import { ChevronLeft, Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/avatar";
import { CategoryPicker } from "@/components/activity/category-picker";
import { Money } from "@/components/money";
import { AmountInput } from "@/components/sheets/parts";
import { inputClass } from "@/components/sheet";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { firstName, names, splitWords } from "@/lib/tab/review";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, formatDay, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

import { Card, CardHead, enterSaves, Kbd, MainButton, plainKey, SideButton, type CardSave } from "./parts";

/** Faces shown before + Add on a phone: the suggested people first. */
const FACES = 4;

/**
 * A money-out card: "Who was this for?" as faces. You're always in it; the
 * people Tab suggests are pre-ticked only when you split this merchant with
 * them twice before, and the card says so. Tapping a face splits evenly at
 * once; tapping an amount opens custom amounts, which must add up to the row.
 * Nothing is saved until you press a button.
 */
export function SpendCard({
  view,
  suggestion,
  busy,
  onSave,
  onCategory,
}: {
  view: RowView;
  suggestion: SplitSuggestion | undefined;
  /** The last save is on its way: the main button says Saving…. */
  busy: boolean;
  onSave: CardSave;
  onCategory: (categoryId: string | null) => void;
}) {
  const tab = useTabView();
  const { row, labels } = view;
  const people = tab.state.ledger.people.filter((p) => p.id !== ME);
  const nameOf = (id: PersonId) => (id === ME ? "You" : (people.find((p) => p.id === id)?.name ?? "Someone"));
  const ticked = suggestion?.ticked ?? [];
  // A row you already split (a carried-over label) starts as it is; otherwise from the suggestion.
  const savedOthers = labels.shares.filter((s) => s.person !== ME).map((s) => s.person);
  const [selected, setSelected] = useState<PersonId[]>(() => (savedOthers.length ? savedOthers : ticked.map((t) => t.person)));
  const [touched, setTouched] = useState(false);
  const [extra, setExtra] = useState<PersonId[]>([]);
  const [custom, setCustom] = useState<Record<PersonId, string> | null>(null);
  const [problem, setProblem] = useState("");

  const order = suggestion?.order ?? people.map((p) => p.id);
  const faces = [...new Set([...order.slice(0, FACES), ...selected, ...extra])].filter((id) => people.some((p) => p.id === id));
  const splitWith = [ME, ...selected];
  const even = evenShares(row.amount, splitWith);
  const evenOf = (id: PersonId) => (even.ok ? Math.abs(even.value.find((s) => s.person === id)?.amount ?? 0) : 0);

  const toggle = (id: PersonId) => {
    setTouched(true);
    setProblem("");
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const justMe = () => {
    const already = labels.shares.length === 1 && labels.shares[0]?.person === ME;
    // Nothing to change on the split: just mark it checked (one history entry either way).
    onSave(already ? { kind: "review", rowId: row.id } : { kind: "justMe", rowId: row.id }, { kind: "other", words: `${row.name}: just you` });
  };
  const split = () => {
    if (selected.length === 0) return justMe();
    if (!even.ok) return;
    onSave({ kind: "splitEven", rowId: row.id, people: splitWith }, { kind: "split", words: splitWords(row.name, even.value, nameOf) });
  };
  const notMine = () => {
    if (selected.length === 0) return setProblem("Tap who it was for first, then Not mine.");
    const shares = evenShares(row.amount, selected);
    if (!shares.ok) return;
    onSave({ kind: "notMine", rowId: row.id, people: selected }, { kind: "split", words: splitWords(row.name, shares.value, nameOf) });
  };
  const transfer = () => onSave({ kind: "setType", rowId: row.id, type: "Transfer" }, { kind: "other", words: `${row.name}: a transfer between your accounts` });
  const openCustom = () => setCustom(Object.fromEntries(splitWith.map((id) => [id, centsInput(evenOf(id))])));

  // 1–9 toggle the faces in order, ↵ saves, M just me, N not mine, T transfer (the queue handles → and Esc).
  useEffect(() => {
    if (custom) return;
    const onKey = (event: KeyboardEvent) => {
      if (!plainKey(event)) return;
      const key = event.key.toLowerCase();
      const digit = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
      const face = faces[digit];
      if (face) toggle(face);
      else if (event.key === "Enter" && enterSaves(event.target)) split();
      else if (key === "m") justMe();
      else if (key === "n") notMine();
      else if (key === "t") transfer();
      else return;
      event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  if (custom) {
    return (
      <CustomAmounts
        busy={busy}
        title={row.name}
        amount={row.amount}
        people={splitWith}
        nameOf={nameOf}
        values={custom}
        onChange={setCustom}
        onBack={() => setCustom(null)}
        onSave={(shares) =>
          onSave(
            { kind: "splitCustom", rowId: row.id, shares },
            { kind: "split", words: splitWords(row.name, shares, nameOf) },
          )
        }
      />
    );
  }

  const why =
    !touched && ticked.length > 0 && selected.length === ticked.length
      ? `${names(ticked.map((t) => firstName(nameOf(t.person))))} ${ticked.length === 1 ? "is" : "are"} ticked: you split ${row.name} with ${
          ticked.length === 1 ? "them" : "each of them"
        } ${ticked.length === 1 ? `${ticked[0]?.times ?? 0} times` : `at least ${Math.min(...ticked.map((t) => t.times))} times`}. Tap to change.`
      : selected.length > 0
        ? "Even split. Tap any amount to change it."
        : "Tap a face to split it evenly.";

  const meta = [accountLabel(view.account), view.category?.name ?? "No category", formatDay(view.date)].join(" · ");

  return (
    <div className="flex flex-col gap-4">
      <Card label={`${row.name}, ${formatCents(row.amount)}`}>
        <CardHead title={row.name} logoUrl={row.logoUrl} meta={meta} amount={row.amount} currency={row.currency} />
        <div className="flex flex-col gap-3">
          <h3 className="text-title font-semibold">Who was this for?</h3>
          <ul aria-label="Who was this for" className="flex flex-wrap gap-x-1 gap-y-3 max-md:justify-between">
            <li>
              <Face name="You" me selected amount={evenOf(ME)} onAmount={openCustom} />
            </li>
            {faces.map((id, i) => (
              <li key={id}>
                <Face
                  name={nameOf(id)}
                  selected={selected.includes(id)}
                  amount={evenOf(id)}
                  keyName={i < 9 ? String(i + 1) : undefined}
                  onToggle={() => toggle(id)}
                  onAmount={openCustom}
                />
              </li>
            ))}
            <li>
              <AddPerson
                exclude={faces}
                onPick={(id) => {
                  setExtra((e) => [...e, id]);
                  setTouched(true);
                  setSelected((s) => (s.includes(id) ? s : [...s, id]));
                }}
              />
            </li>
          </ul>
          <p data-testid="split-why" className="text-caption text-muted-foreground">
            {why}
          </p>
          {problem && (
            <p role="alert" className="text-caption font-medium text-attention">
              {problem}
            </p>
          )}
        </div>
      </Card>
      <MainButton busy={busy} onClick={split}>{selected.length === 0 ? "Just me · Next" : `Split ${selected.length + 1} ways · Next`}</MainButton>
      <div className="flex flex-wrap justify-center gap-2">
        {selected.length > 0 && (
          <SideButton keyName="M" onClick={justMe}>
            Just me
          </SideButton>
        )}
        <SideButton keyName="N" onClick={notMine}>
          Not mine
        </SideButton>
        <SideButton keyName="T" onClick={transfer}>
          Transfer
        </SideButton>
        <CategoryButton value={labels.categoryId} onPick={onCategory} />
      </div>
    </div>
  );
}

/** One face: tap it to put them in (or take them out); tap the amount under it to set amounts by hand. */
function Face({
  name,
  me,
  selected,
  amount,
  keyName,
  onToggle,
  onAmount,
}: {
  name: string;
  me?: boolean;
  selected: boolean;
  amount: number;
  keyName?: string | undefined;
  onToggle?: () => void;
  onAmount: () => void;
}) {
  return (
    <div className="flex w-[3.75rem] flex-col items-center gap-1.5">
      <button
        type="button"
        data-face
        role={me ? undefined : "checkbox"}
        aria-checked={me ? undefined : selected}
        aria-label={me ? "You, always in it" : `${name}${keyName ? ` (${keyName})` : ""}`}
        disabled={me}
        onClick={onToggle}
        className={cn(
          "tap press rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-100",
          selected && !me && "ring-2 ring-positive ring-offset-2 ring-offset-card",
        )}
      >
        {me ? (
          <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-primary text-body font-semibold text-primary-foreground">
            You
          </span>
        ) : (
          <Avatar name={name} size="lg" muted={!selected} />
        )}
      </button>
      {selected ? (
        <button
          type="button"
          onClick={onAmount}
          data-testid="face-amount"
          aria-label={`${me ? "Your" : `${firstName(name)}'s`} share ${formatCents(amount)}: set amounts`}
          className="hit flex flex-col items-center text-caption tabular-nums text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          <span className="hidden max-w-[3.75rem] truncate font-medium text-foreground md:block">{me ? "You" : firstName(name)}</span>
          <Money cents={amount} />
        </button>
      ) : (
        <span className="max-w-[3.75rem] truncate text-caption text-muted-foreground">
          {firstName(name)}
          {keyName && (
            <>
              {" "}
              <Kbd>{keyName}</Kbd>
            </>
          )}
        </span>
      )}
    </div>
  );
}

/** + Add: search your people, or add someone new (through the write path, as a new person). */
function AddPerson({ exclude, onPick }: { exclude: PersonId[]; onPick: (id: PersonId) => void }) {
  const tab = useTabView();
  const store = useTabStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const people = tab.state.ledger.people.filter((p) => p.id !== ME && !exclude.includes(p.id));
  const needle = q.trim().toLowerCase();
  const matches = people.filter((p) => !needle || p.name.toLowerCase().includes(needle));
  const exact = tab.state.ledger.people.some((p) => p.name.toLowerCase() === needle);
  const pick = (id: PersonId) => {
    onPick(id);
    setOpen(false);
    setQ("");
  };
  const create = async () => {
    const name = q.trim();
    const result = await store.change({ kind: "createPerson", name });
    if (!result.ok) return setError(result.error);
    // Names are unique (the write path refuses a second Alex), so the new person is the one with this name.
    const made = store.getView().state.ledger.people.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (made) pick(made.id);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className="flex w-[3.75rem] flex-col items-center gap-1.5">
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="Add someone"
            className="tap press flex size-14 items-center justify-center rounded-full border-2 border-dashed border-field-edge text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            <Plus className="size-5" aria-hidden />
          </button>
        </Popover.Trigger>
        <span className="text-caption text-muted-foreground">Add</span>
      </div>
      <Popover.Portal>
        <Popover.Content
          role="dialog"
          aria-label="Add someone"
          align="end"
          sideOffset={6}
          className="z-50 flex w-72 flex-col gap-2 rounded-xl border bg-popover p-2 text-popover-foreground shadow-lg"
        >
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && matches[0]) pick(matches[0].id);
              else if (e.key === "Enter" && needle && !exact) void create();
            }}
            placeholder="Search or add a name"
            aria-label="Search or add a name"
            className={inputClass}
          />
          <ul className="flex max-h-60 flex-col overflow-y-auto">
            {matches.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => pick(p.id)} className="tap flex h-11 w-full items-center gap-3 rounded-md px-2 text-left hover:bg-accent">
                  <Avatar name={p.name} size="sm" />
                  <span className="truncate">{p.name}</span>
                </button>
              </li>
            ))}
            {needle && !exact && (
              <li>
                <button type="button" onClick={() => void create()} className="tap flex h-11 w-full items-center gap-3 rounded-md px-2 text-left font-medium hover:bg-accent">
                  <Plus className="size-4" aria-hidden />
                  Add “{q.trim()}” as a new person
                </button>
              </li>
            )}
            {matches.length === 0 && !needle && <li className="px-2 py-3 text-caption text-muted-foreground">Everyone is on the card. Type a new name to add someone.</li>}
          </ul>
          {error && (
            <p role="alert" className="px-2 text-caption text-destructive">
              {error}
            </p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Category: the same picker as a row's own screen; it saves on its own and the card stays, to finish who it was for. */
function CategoryButton({ value, onPick }: { value: string | null; onPick: (id: string | null) => void }) {
  return (
    <div className="[&_button]:h-11 [&_button]:rounded-full">
      <CategoryPicker value={value} onPick={onPick} label="Category" />
    </div>
  );
}

/** Amounts by hand: each person's share, adding up exactly to the row (rule 4) before it saves. */
function CustomAmounts({
  busy,
  title,
  amount,
  people,
  nameOf,
  values,
  onChange,
  onBack,
  onSave,
}: {
  busy: boolean;
  title: string;
  amount: number;
  people: PersonId[];
  nameOf: (id: PersonId) => string;
  values: Record<PersonId, string>;
  onChange: (values: Record<PersonId, string>) => void;
  onBack: () => void;
  onSave: (shares: { person: PersonId; amount: number }[]) => void;
}) {
  const [tried, setTried] = useState(false);
  const total = Math.abs(amount);
  const cents = people.map((id) => parseCents(values[id] ?? ""));
  const bad = cents.some((c) => c === null);
  const sum = cents.reduce<number>((a, c) => a + (c ?? 0), 0);
  const gap = total - sum;
  const sign = amount < 0 ? -1 : 1;
  const save = () => {
    setTried(true);
    if (bad || gap !== 0) return;
    onSave(people.map((person, i) => ({ person, amount: sign * (cents[i] ?? 0) })));
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("[role=dialog]")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onBack();
      } else if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && enterSaves(event.target) && !document.querySelector("[role=dialog]")) {
        event.preventDefault();
        save();
      }
    };
    document.addEventListener("keydown", onKey, { capture: true });
    return () => document.removeEventListener("keydown", onKey, { capture: true });
  });
  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className="tap -ml-2 inline-flex h-10 w-fit items-center gap-1 rounded-md px-2 text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden />
        Back to card
      </button>
      <Card label={`Amounts for ${title}`}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-title font-semibold">{title}</h2>
          <Money cents={amount} className="text-title" />
        </div>
        <ul className="flex flex-col divide-y">
          {people.map((id, i) => (
            <li key={id} className="flex items-center gap-3 py-3">
              {id === ME ? (
                <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-primary text-body font-semibold text-primary-foreground">
                  Y
                </span>
              ) : (
                <Avatar name={nameOf(id)} size="md" />
              )}
              <span className="min-w-0 flex-1 truncate">{nameOf(id)}</span>
              <AmountInput
                label={id === ME ? "Your share" : `${nameOf(id)}'s share`}
                value={values[id] ?? ""}
                invalid={tried && cents[i] === null}
                onChange={(text) => onChange({ ...values, [id]: text })}
              />
            </li>
          ))}
        </ul>
        <p data-testid="adds-up" className="flex items-baseline justify-between border-t pt-3 text-caption">
          <span className="text-muted-foreground">Adds up to</span>
          {bad ? (
            <span className={cn("font-semibold", tried ? "text-destructive" : "text-muted-foreground")}>Amounts are dollars and cents</span>
          ) : gap === 0 ? (
            <span className="font-semibold text-positive">
              <Money cents={sum} /> ✓
            </span>
          ) : (
            <span className={cn("font-semibold", tried ? "text-destructive" : "text-attention")}>
              <Money cents={sum} /> · <Money cents={Math.abs(gap)} /> {gap > 0 ? "to go" : "over"}
            </span>
          )}
        </p>
        {tried && !bad && gap !== 0 && (
          <p role="alert" className="text-caption text-destructive">
            The shares have to add up to {formatCents(total)}.
          </p>
        )}
      </Card>
      <MainButton busy={busy} onClick={save}>Save · Next</MainButton>
    </div>
  );
}

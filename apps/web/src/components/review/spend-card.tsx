"use client";

import { evenShares, ME, type PersonId, type SplitSuggestion } from "@tab/ledger";
import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";

import { useKeys, useNow } from "@/lib/use-now";

import { Avatar } from "@/components/avatar";
import { Money } from "@/components/money";
import { Face, PeoplePicker, type AddResult } from "@/components/people/people-picker";
import { AmountInput } from "@/components/sheets/parts";
import { centsInput, formatCents, parseCents } from "@/lib/money";
import { inSplitOrder } from "@/lib/people";
import type { Change } from "@/lib/labels/changes";
import { firstName, names } from "@/lib/tab/review";
import { useTabStore, useTabView } from "@/lib/tab/store";
import { accountLabel, type RowView } from "@/lib/tab/views";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";

import { Card, CardHead, enterSaves, MainButton, plainKey, SideButton, type CardProps } from "./parts";

/**
 * A money-out card: "Who was this for?" as faces. You're always in it; the
 * people Tab suggests are pre-ticked only when you split this merchant with
 * them twice before, and the card says so. Tapping a face splits evenly at
 * once; tapping an amount opens custom amounts, which must add up to the row.
 * A button drafts the answer (it counts nowhere until you confirm); a card
 * with a draft opens on it.
 */
export function SpendCard({
  view,
  suggestion,
  draft,
  onAnswer,
  onWorking,
  category,
}: CardProps & {
  view: RowView;
  suggestion: SplitSuggestion | undefined;
}) {
  const thisYear = useThisYear();
  const tab = useTabView();
  const store = useTabStore();
  const { row, labels } = view;
  const people = tab.state.ledger.people.filter((p) => p.id !== ME);
  const nameOf = (id: PersonId) => (id === ME ? "You" : (people.find((p) => p.id === id)?.name ?? "Someone"));
  const ticked = suggestion?.ticked ?? [];
  // A draft opens as you drafted it; a row you already split (a carried-over label) as it is; otherwise from the suggestion.
  const drafted = draftedPeople(draft?.draft.answer ?? null);
  const savedOthers = labels.shares.filter((s) => s.person !== ME).map((s) => s.person);
  const [selected, setSelected] = useState<PersonId[]>(() => drafted ?? (savedOthers.length ? savedOthers : ticked.map((t) => t.person)));
  const [touched, setTouched] = useState(false);
  const [custom, setCustom] = useState<Record<PersonId, string> | null>(null);
  const [problem, setProblem] = useState("");

  // The faces in the suggestion's order (the people you split with most first); anyone it doesn't know yet (someone
  // you just added) after them.
  const inOrder = inSplitOrder(people, suggestion?.order ?? []);
  const splitWith = [ME, ...selected];
  const even = evenShares(row.amount, splitWith);
  // Amounts you drafted by hand stand while the people are as you drafted them (and still add up to the row).
  const a = draft?.draft.answer;
  const draftedCustom =
    !touched && a?.kind === "splitCustom" && a.shares.reduce((sum, x) => sum + x.amount, 0) === row.amount ? a.shares : null;
  const evenOf = (id: PersonId) =>
    draftedCustom ? Math.abs(draftedCustom.find((s) => s.person === id)?.amount ?? 0) : even.ok ? Math.abs(even.value.find((s) => s.person === id)?.amount ?? 0) : 0;

  const justMeAnswer = (): Change => {
    const already = labels.shares.length === 1 && labels.shares[0]?.person === ME;
    // Nothing to change on the split: just mark it checked.
    return already ? { kind: "review", rowId: row.id } : { kind: "justMe", rowId: row.id };
  };
  /** What the main button answers now: the split as the faces show it. */
  const splitAnswer = (people: PersonId[]): Change =>
    people.length === 0 ? justMeAnswer() : draftedCustom ? { kind: "splitCustom", rowId: row.id, shares: draftedCustom } : { kind: "splitEven", rowId: row.id, people: [ME, ...people] };

  const toggle = (id: PersonId) => {
    setTouched(true);
    setProblem("");
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };
  // While you change the faces, what the card would answer now: going Back or jumping away keeps it as the draft.
  useEffect(() => {
    if (touched) onWorking(splitAnswer(selected));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change you make on the card counts
  }, [touched, selected]);

  const justMe = () => onAnswer(justMeAnswer());
  // Enter and the main button answer with every face you tapped so far, even one a moment ago (`useNow`).
  const split = useNow(() => {
    if (selected.length > 0 && !even.ok) return;
    onAnswer(splitAnswer(selected));
  });
  const notMine = () => {
    if (selected.length === 0) return setProblem("Tap who it was for first, then Not mine.");
    onAnswer({ kind: "notMine", rowId: row.id, people: selected });
  };
  const transfer = () => onAnswer({ kind: "setType", rowId: row.id, type: "Transfer" });
  const openCustom = () => setCustom(Object.fromEntries(splitWith.map((id) => [id, centsInput(evenOf(id))])));

  // Someone new, made through the write path (as a new person: that much is saved), then ticked as a draft.
  const addNew = async (name: string): Promise<AddResult> => {
    const result = await store.change({ kind: "createPerson", name });
    if (!result.ok) return { ok: false, error: result.error };
    // Names are unique (the write path refuses a second Alex), so the new person is the one with this name.
    const made = store.getView().state.ledger.people.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
    return made ? { ok: true, id: made.id } : { ok: false, error: "Added, but it couldn't be read back. Reload to see them." };
  };

  // ↵ saves, M just me, N not mine, T transfer (the picker handles / and 1–9; the queue → and Esc).
  useKeys((event) => {
    if (custom || !plainKey(event)) return;
    const key = event.key.toLowerCase();
    if (event.key === "Enter" && enterSaves(event.target)) split();
    else if (key === "m") justMe();
    else if (key === "n") notMine();
    else if (key === "t") transfer();
    else return;
    event.preventDefault();
  });

  if (custom) {
    return (
      <CustomAmounts
        title={row.name}
        amount={row.amount}
        people={splitWith}
        nameOf={nameOf}
        values={custom}
        onChange={setCustom}
        onBack={() => setCustom(null)}
        onSave={(shares) => onAnswer({ kind: "splitCustom", rowId: row.id, shares })}
      />
    );
  }

  const why =
    !touched && ticked.length > 0 && selected.length === ticked.length
      ? `${names(ticked.map((t) => firstName(nameOf(t.person))))} ${ticked.length === 1 ? "is" : "are"} ticked: you split ${row.name} with ${
          ticked.length === 1 ? "them" : "each of them"
        } ${ticked.length === 1 ? `${ticked[0]?.times ?? 0} of ${ticked[0]?.of ?? 0} times` : `at least ${Math.min(...ticked.map((t) => t.times))} of ${ticked[0]?.of ?? 0} times`}. Tap to change.`
      : selected.length > 0
        ? "Even split. Tap any amount to change it."
        : "Tap a face to split it evenly.";

  const meta = [accountLabel(view), formatDay(view.date, thisYear, { weekday: true })].join(" · ");

  return (
    <div className="flex flex-col gap-4">
      <Card label={`${row.name}, ${formatCents(row.amount)}`}>
        <CardHead name={row.name} title={view.knownAs ? `${row.name} → ${view.knownAs}` : row.name} logoUrl={row.logoUrl} meta={meta} amount={row.amount} currency={row.currency} />
        {category}
        <div className="flex flex-col gap-3">
          <PeoplePicker
            heading={<h3 className="text-title font-semibold">Who was this for?</h3>}
            people={inOrder}
            selected={selected}
            onToggle={toggle}
            onAddNew={addNew}
            lead={<Face name="You" me selected detail={<FaceAmount me name="You" amount={evenOf(ME)} onAmount={openCustom} />} />}
            detail={(id) => (selected.includes(id) ? <FaceAmount name={nameOf(id)} amount={evenOf(id)} onAmount={openCustom} /> : undefined)}
            keys
          />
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
      <MainButton onClick={split}>{selected.length === 0 ? "Just me · Next" : `Split ${selected.length + 1} ways · Next`}</MainButton>
      <div className="flex flex-wrap justify-center gap-2">
        {/* Always these two, in this order, so nothing moves under your thumb (Just me is the main button with no one ticked, or M). */}
        <SideButton keyName="N" onClick={notMine}>
          Not mine
        </SideButton>
        <SideButton keyName="T" onClick={transfer}>
          Transfer
        </SideButton>
      </div>
    </div>
  );
}

/** Under a ticked face: their share. Tap it to set amounts by hand. */
function FaceAmount({ name, me, amount, onAmount }: { name: string; me?: boolean; amount: number; onAmount: () => void }) {
  return (
    <button
      type="button"
      onClick={onAmount}
      data-testid="face-amount"
      aria-label={`${me ? "Your" : `${firstName(name)}'s`} share ${formatCents(amount)}: set amounts`}
      className="hit flex flex-col items-center text-caption tabular-nums text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      <span className="max-w-[3.75rem] truncate font-medium text-foreground">{me ? "You" : firstName(name)}</span>
      <Money cents={amount} />
    </button>
  );
}

/** Amounts by hand: each person's share, adding up exactly to the row (rule 4) before it saves. */
function CustomAmounts({
  title,
  amount,
  people,
  nameOf,
  values,
  onChange,
  onBack,
  onSave,
}: {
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
  // Saves the amounts as typed so far, even a keystroke a moment ago (`useNow`).
  const save = useNow(() => {
    setTried(true);
    if (bad || gap !== 0) return;
    onSave(people.map((person, i) => ({ person, amount: sign * (cents[i] ?? 0) })));
  });
  useKeys(
    (event) => {
      if (event.key === "Escape" && !document.querySelector("[role=dialog]")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onBack();
      } else if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && enterSaves(event.target) && !document.querySelector("[role=dialog]")) {
        event.preventDefault();
        save();
      }
    },
    { capture: true },
  );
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
      <MainButton onClick={save}>Save · Next</MainButton>
    </div>
  );
}

/** The people a drafted answer splits with (besides you): none for Just me or a transfer; null when there's no draft to open on. */
function draftedPeople(answer: Change | null): PersonId[] | null {
  if (!answer) return null;
  switch (answer.kind) {
    case "splitEven":
      return answer.people.filter((p) => p !== ME);
    case "notMine":
      return answer.people;
    case "splitCustom":
      return answer.shares.filter((s) => s.person !== ME && s.amount !== 0).map((s) => s.person);
    default:
      return [];
  }
}

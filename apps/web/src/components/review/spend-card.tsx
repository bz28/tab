"use client";

import { evenShares, ME, type PersonId, type SplitSuggestion } from "@tab/ledger";
import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";

import { useKeys, useNow } from "@/lib/use-now";

import { Avatar } from "@/components/avatar";
import { Money } from "@/components/money";
import { AmountInput } from "@/components/sheets/parts";
import { SplitBalance } from "@/components/split/split-balance";
import { SplitFaces, useAddPerson } from "@/components/split/split-faces";
import { centsInput, formatCents } from "@/lib/money";
import { inSplitOrder } from "@/lib/people";
import type { Change } from "@/lib/labels/changes";
import { customSplit, putOnMe, type TypedSplit } from "@/lib/labels/custom-split";
import { firstName, names } from "@/lib/tab/review";
import { useTabView } from "@/lib/tab/store";
import { sessionFaces, useReviewSession } from "@/lib/tab/review-session";
import { displayName, shortAccountLabel, type RowView } from "@/lib/tab/views";
import { FACES } from "@/components/people/people-picker";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { Card, CardHead, enterSaves, KeyHints, MainButton, plainKey, SideButton, type CardProps } from "./parts";
import { formatCount } from "@/lib/counts";

/**
 * A money-out card: "Who was this for?" as faces. You're always in it; the
 * people Tab suggests are pre-ticked only when you split this merchant with
 * them twice before, and the card says so. Tapping a face splits evenly at
 * once; tapping an amount opens custom amounts, where yours is the rest of
 * the row (`customSplit`, the Split sheet's own), so they add up by themselves.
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
  const { row, labels } = view;
  const people = tab.state.ledger.people.filter((p) => p.id !== ME);
  const nameOf = (id: PersonId) => (id === ME ? "You" : (people.find((p) => p.id === id)?.name ?? "Someone"));
  const ticked = suggestion?.ticked ?? [];
  // A draft opens as you drafted it; a row you already split (a carried-over label) as it is; otherwise from the suggestion.
  const drafted = draftedPeople(draft?.draft.answer ?? null);
  const savedOthers = labels.shares.filter((s) => s.person !== ME).map((s) => s.person);
  const [selected, setSelected] = useState<PersonId[]>(() => drafted ?? (savedOthers.length ? savedOthers : ticked.map((t) => t.person)));
  const [touched, setTouched] = useState(false);
  const [custom, setCustom] = useState<TypedSplit | null>(null);
  const [problem, setProblem] = useState("");

  // The faces in the suggestion's order (the people you split with most first); anyone it doesn't know yet (someone
  // you just added) after them.
  // The faces in one order for the whole sitting (most split with first, frozen when you started, `sessionFaces`), so
  // a face and its number key stay put from card to card; anyone it doesn't know yet (someone just added) after.
  const session = useReviewSession();
  const order = tab.splitOrder;
  const orderKey = order.join(",");
  useEffect(() => session.keepFaces(order), [orderKey]); // eslint-disable-line react-hooks/exhaustive-deps -- once per order
  const inOrder = inSplitOrder(people, sessionFaces(session.faces, order));
  // How many faces the picker shows now (its own rule: See all, anyone ticked or kept): the number keys are theirs.
  const [faces, setFaces] = useState(() => Math.min(FACES, inOrder.length));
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
  // Custom starts from the amounts on the faces; yours is the rest of the row until you type it.
  const openCustom = () => setCustom({ members: splitWith, amounts: Object.fromEntries(splitWith.map((id) => [id, centsInput(evenOf(id))])), pinned: false });

  // Someone new, made through the write path (as a new person: that much is saved), then ticked as a draft.
  const addNew = useAddPerson();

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
        nameOf={nameOf}
        typed={custom}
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

  // The day first: it says more about who it was for than the account does (the card's head truncates the end).
  const meta = [formatDay(view.date, thisYear, { weekday: true }), shortAccountLabel(view)].join(" · ");

  return (
    <div className="flex flex-col gap-4">
      <Card label={`${row.name}, ${formatCents(row.amount)}`}>
        <CardHead name={row.name} title={view.knownAs ? `${displayName(row.name)} → ${view.knownAs}` : displayName(row.name)} logoUrl={row.logoUrl} meta={meta} amount={row.amount} currency={row.currency} />
        {category}
        <div className="flex flex-col gap-3">
          <SplitFaces
            heading={
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-title font-semibold">Who was this for?</h3>
                <span data-testid="faces-order" className="shrink-0 text-caption text-muted-foreground">
                  Most split with first
                </span>
              </div>
            }
            people={inOrder}
            selected={selected}
            onToggle={toggle}
            onAddNew={addNew}
            amountOf={evenOf}
            onAmount={openCustom}
            keys
            onFacesShown={setFaces}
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
      <MainButton onClick={split}>{selected.length === 0 ? "Just me · Next" : `Split ${formatCount(selected.length + 1)} ways · Next`}</MainButton>
      <div className="flex flex-wrap justify-center gap-2">
        {/* Always these two, in this order, so nothing moves under your thumb (Just me is the main button with no one ticked, or M). */}
        <SideButton keyName="N" onClick={notMine}>
          Not mine
        </SideButton>
        <SideButton keyName="T" onClick={transfer}>
          Transfer
        </SideButton>
      </div>
      <KeyHints keys={[faceKeys(faces), "/ find someone", "↵ next", "M just me", "N not mine", "T transfer"]} />
    </div>
  );
}

/** The number keys a card's faces have, in words: "1–4 pick people", "1 picks a person" for one, none without faces. */
const faceKeys = (n: number): string | null => (n <= 0 ? null : n === 1 ? "1 picks a person" : `1–${Math.min(9, n)} pick people`);

/**
 * Amounts by hand: each person's share, yours the rest of the row until you
 * type it (`customSplit`, the Split sheet's model), so they add up by
 * themselves (rule 4). Typed yours, what's left to place shows under them
 * with "Put it on me".
 */
function CustomAmounts({
  title,
  amount,
  nameOf,
  typed,
  onChange,
  onBack,
  onSave,
}: {
  title: string;
  amount: number;
  nameOf: (id: PersonId) => string;
  typed: TypedSplit;
  onChange: (typed: TypedSplit) => void;
  onBack: () => void;
  onSave: (shares: { person: PersonId; amount: number }[]) => void;
}) {
  const [tried, setTried] = useState(false);
  const split = customSplit(amount, typed);
  // Saves the amounts as typed so far, even a keystroke a moment ago (`useNow`).
  const save = useNow(() => {
    setTried(true);
    if (split.missing || split.left !== 0) return;
    onSave(split.shares);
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
          {typed.members.map((id) => (
            <li key={id} className="flex items-center gap-3 py-3">
              {id === ME ? (
                <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-primary text-body font-semibold text-primary-foreground">
                  Y
                </span>
              ) : (
                <Avatar name={nameOf(id)} size="md" />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{nameOf(id)}</span>
                {id === ME && split.rest && <span className="text-caption text-muted-foreground">the rest</span>}
              </span>
              <AmountInput
                label={id === ME ? "Your share" : `${nameOf(id)}'s share`}
                value={id === ME && split.rest ? centsInput(split.shares.find((s) => s.person === ME)?.amount ?? 0) : (typed.amounts[id] ?? "")}
                invalid={tried && split.missing === id}
                // Typing your own stops you taking the rest: then what's left to place shows below.
                onChange={(text) => onChange({ ...typed, amounts: { ...typed.amounts, [id]: text }, pinned: typed.pinned || id === ME })}
              />
            </li>
          ))}
        </ul>
        <div className="border-t pt-2">
          <SplitBalance row={amount} split={split} tried={tried} onPutOnMe={() => onChange(putOnMe(typed))} />
        </div>
        {tried && split.missing && (
          <p role="alert" className="text-caption text-destructive">
            Type an amount for {split.missing === ME ? "yourself" : nameOf(split.missing)}: dollars and cents.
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

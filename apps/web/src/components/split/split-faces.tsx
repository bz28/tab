"use client";

import { ME, type Cents, type PersonId } from "@tab/ledger";

import { Money } from "@/components/money";
import { Face, PeoplePicker, type AddResult, type PickerPerson } from "@/components/people/people-picker";
import { formatCents } from "@/lib/money";
import { firstName } from "@/lib/tab/review";
import { useTabStore } from "@/lib/tab/store";

/** Someone new from the faces' search: made through the write path (that much is saved at once), then ticked. */
export function useAddPerson(): (name: string) => Promise<AddResult> {
  const store = useTabStore();
  return async (name) => {
    const result = await store.change({ kind: "createPerson", name });
    if (!result.ok) return { ok: false, error: result.error };
    // Names are unique (the write path refuses a second Alex), so the new person is the one with this name.
    const made = store.getView().state.ledger.people.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
    return made ? { ok: true, id: made.id } : { ok: false, error: "Added, but it couldn't be read back. Reload to see them." };
  };
}

/**
 * "Who was this for?" as faces, the review card's and the Add form's: you
 * always in it, everyone you tick beside you, and under each ticked face
 * their share (`amountOf`, cents, no sign). With `onAmount`, tapping a share
 * opens amounts by hand.
 */
export function SplitFaces({
  heading,
  people,
  selected,
  onToggle,
  onAddNew,
  amountOf,
  onAmount,
  keys = false,
  onFacesShown,
}: {
  heading: React.ReactNode;
  people: readonly PickerPerson[];
  selected: readonly PersonId[];
  onToggle: (id: PersonId) => void;
  onAddNew: (name: string) => Promise<AddResult>;
  amountOf: (id: PersonId) => Cents;
  onAmount?: (() => void) | undefined;
  keys?: boolean;
  /** How many faces show now (the picker's own rule): the card's keys line says exactly these. */
  onFacesShown?: (count: number) => void;
}) {
  const nameOf = (id: PersonId) => people.find((p) => p.id === id)?.name ?? "Someone";
  return (
    <PeoplePicker
      heading={heading}
      people={people}
      selected={selected}
      onToggle={onToggle}
      onAddNew={onAddNew}
      lead={<Face name="You" me selected detail={<FaceAmount me name="You" amount={amountOf(ME)} onAmount={onAmount} />} />}
      detail={(id) => (selected.includes(id) ? <FaceAmount name={nameOf(id)} amount={amountOf(id)} onAmount={onAmount} /> : undefined)}
      keys={keys}
      {...(onFacesShown ? { onFacesShown } : {})}
    />
  );
}

/** Under a ticked face: their share. With `onAmount`, tap it to set amounts by hand. */
function FaceAmount({ name, me, amount, onAmount }: { name: string; me?: boolean; amount: number; onAmount?: (() => void) | undefined }) {
  const inner = (
    <>
      <span className="max-w-[3.75rem] truncate font-medium text-foreground">{me ? "You" : firstName(name)}</span>
      <Money cents={amount} />
    </>
  );
  if (!onAmount) {
    return (
      <span data-testid="face-amount" className="flex flex-col items-center text-caption tabular-nums text-muted-foreground">
        {inner}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onAmount}
      data-testid="face-amount"
      aria-label={`${me ? "Your" : `${firstName(name)}'s`} share ${formatCents(amount)}: set amounts`}
      className="hit flex flex-col items-center text-caption tabular-nums text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      {inner}
    </button>
  );
}

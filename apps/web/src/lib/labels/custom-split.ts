/**
 * Custom amounts as you type them, the one model the Split sheet and the
 * review card both use: everyone's amount as typed, yours "the rest" (the
 * row less everyone else's, `restOnMe`) until you type your own, and what's
 * left to place (`leftToPlace`) when they don't add up. Taking someone out
 * is the ledger's own rule (`sharesWithout`), the same one the save uses, so
 * what you see before saving is what's saved. All cents; the math is in
 * `@tab/ledger`.
 */
import { leftToPlace, ME, restOnMe, sharesWithout, sum, type Cents, type PersonId, type Share } from "@tab/ledger";

import { centsInput, parseCents } from "@/lib/money";

import { money } from "./words";

/** What you've typed: an amount per person (dollars and cents, no sign), and whether you typed your own (`pinned`). */
export interface TypedSplit {
  members: readonly PersonId[];
  amounts: Readonly<Record<PersonId, string>>;
  pinned: boolean;
}

export interface CustomSplit {
  /** The shares as they'd save, with the row's sign: yours the rest unless you typed it (never past $0). */
  shares: Share[];
  /** Whether your share is the rest (you're in it and haven't typed yours). */
  rest: boolean;
  /** The first person whose amount isn't dollars and cents yet (never you while you're the rest). */
  missing: PersonId | null;
  /** What's still to place: above $0 short, below $0 over, $0 when it adds up (`leftToPlace`). */
  left: Cents;
}

export function customSplit(row: Cents, typed: TypedSplit): CustomSplit {
  const rest = !typed.pinned && typed.members.includes(ME);
  let missing: PersonId | null = null;
  const as = typed.members.map((person) => {
    const cents = parseCents(typed.amounts[person] ?? "");
    if (cents === null && missing === null && !(rest && person === ME)) missing = person;
    // An empty field counts as $0.00 toward what's left.
    return { person, amount: row < 0 ? 0 - (cents ?? 0) : (cents ?? 0) }; // 0 - x, so an empty field is $0, never -0
  });
  // The rest, in the order you're listed; past the row it's $0.00 on yours and the rest shows as over.
  const rested = rest ? restOnMe(row, as) : as;
  const mine = rested.find((s) => s.person === ME)?.amount ?? 0;
  const shares = typed.members.map((person) => {
    const amount = rested.find((s) => s.person === person)?.amount ?? 0;
    return { person, amount: rest && person === ME && mine * row < 0 ? 0 : amount };
  });
  return { shares, rest, missing, left: leftToPlace(row, shares) };
}

/** "Put it on me": you take the rest again, so whatever was left to place is yours and it adds up. */
export const putOnMe = (typed: TypedSplit): TypedSplit => ({ ...typed, members: typed.members.includes(ME) ? typed.members : [ME, ...typed.members], pinned: false });

/**
 * Taking `person` out of the amounts you're typing: their share spreads the
 * ledger's way (`sharesWithout`, custom) over the split as typed (yours the
 * rest, even past the row), and the amounts show the result. `after` is read
 * back from the new amounts, exactly what shows and saves; `before` is what
 * showed before (`spreadWords` says who it went to).
 */
export function removeTyped(row: Cents, typed: TypedSplit, person: PersonId): { typed: TypedSplit; before: Share[]; after: Share[] } | null {
  const before = customSplit(row, typed).shares;
  const rest = !typed.pinned && typed.members.includes(ME);
  const asTyped = rest ? restOnMe(row, before.filter((s) => s.person !== ME)) : before;
  const spread = sharesWithout(row, "custom", asTyped, person);
  if (!spread.ok) return null;
  const next = { ...typed, members: typed.members.filter((p) => p !== person), amounts: { ...typed.amounts, ...Object.fromEntries(spread.value.map((s) => [s.person, centsInput(s.amount)])) } };
  return { typed: next, before, after: customSplit(row, next).shares };
}

/**
 * Who someone's share went to when they came out, from the split before and
 * after: "Sam Park's $40.00 spreads to Alex Chen and you, $20.00 each." or
 * "… to Alex Chen ($13.33) and you ($13.34)." Read off the shares themselves,
 * so it says exactly what's saved.
 */
export function spreadWords(person: PersonId, before: readonly Share[], after: readonly Share[], names: Readonly<Record<PersonId, string>>): string | null {
  const theirs = before.find((s) => s.person === person);
  if (!theirs) return null;
  // Only a split that added up before and after spreads a share: amounts still over the row have nothing to say.
  // Either sign: a sheet's lines are positive cents, the shares a draft asks for carry the row's sign.
  if (sum(before.map((s) => Math.abs(s.amount))) !== sum(after.map((s) => Math.abs(s.amount)))) return null;
  // Everyone else first, you last ("to Alex and you"), each with what they took on.
  const gains = after
    .map((s) => ({ person: s.person, gain: Math.abs(s.amount) - Math.abs(before.find((b) => b.person === s.person)?.amount ?? 0) }))
    .filter((g) => g.gain !== 0)
    .sort((a, b) => Number(a.person === ME) - Number(b.person === ME));
  const name = (p: PersonId) => (p === ME ? "you" : (names[p] ?? "someone"));
  const whose = names[person] ? `${names[person]}'s` : "Their";
  if (gains.length === 0) return `${whose} ${money(Math.abs(theirs.amount))} share comes out.`;
  const list = (parts: string[]) => (parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
  const same = gains.every((g) => g.gain === gains[0]?.gain);
  const start = `${whose} ${money(Math.abs(theirs.amount))} spreads to`;
  if (same && gains.length > 1) return `${start} ${list(gains.map((g) => name(g.person)))}, ${money(gains[0]?.gain ?? 0)} each.`;
  if (gains.length === 1) return `${start} ${name(gains[0]?.person ?? ME)}.`;
  return `${start} ${list(gains.map((g) => `${name(g.person)} (${money(g.gain)})`))}.`;
}

/**
 * Finding someone by name, the one way every people picker does it (the review card's and the Split sheet's).
 * Pure: no I/O, no state.
 */

/** A name as typed or saved, compared without case, accents or extra spaces: "  CHLOÉ  martin" is "chloe martin". */
export function foldName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * The people whose name has `query` in it anywhere (case and accents aside), in the order given: names where it
 * starts a word first ("sa" finds Sam Park before Rosa Lee), then the rest. An empty query finds no one.
 */
export function findPeople<P extends { name: string }>(people: readonly P[], query: string): P[] {
  const needle = foldName(query);
  if (!needle) return [];
  const starts: P[] = [];
  const inside: P[] = [];
  for (const p of people) {
    const name = foldName(p.name);
    if (!name.includes(needle)) continue;
    (` ${name}`.includes(` ${needle}`) ? starts : inside).push(p);
  }
  return [...starts, ...inside];
}

/**
 * Whether `name` is already one of yours, by the write path's rule (case aside): then "Add as a new person" isn't
 * offered, because the write path would refuse it ("You already have Alex Chen").
 */
export function nameTaken(name: string, taken: readonly string[]): boolean {
  const trimmed = name.trim().toLowerCase();
  return taken.some((t) => t.trim().toLowerCase() === trimmed);
}

/**
 * People in the order the faces show them: the ids in `order` first (the people you split with most, from
 * `suggestSplits`), then anyone it doesn't list (someone you just added), as given. The review card and the Split
 * sheet both use it, so they show the same faces.
 */
export function inSplitOrder<P extends { id: string }>(people: readonly P[], order: readonly string[]): P[] {
  const listed = new Set(order);
  return [...order.flatMap((id) => people.filter((p) => p.id === id)), ...people.filter((p) => !listed.has(p.id))];
}

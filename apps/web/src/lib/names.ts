/**
 * A name of yours, a person's or a category's: the write path's one rule for both (`createPerson`, someone new from a
 * payback, `renamePerson`, `createCategory`, `renameCategory`), shared with the screens so they say it where the name
 * is typed. Pure.
 */

/**
 * Whether `name` is already one of `taken` (case aside): then "Add as a new person" isn't offered, because the write
 * path would refuse it ("You already have Alex Chen").
 */
export function nameTaken(name: string, taken: readonly string[]): boolean {
  const trimmed = name.trim().toLowerCase();
  return taken.some((t) => t.trim().toLowerCase() === trimmed);
}

/** Why a name can't be a new one among `taken` (people's, or categories'), or null: blank, over 40 characters, or one you have already. */
export function nameProblem(name: string, taken: readonly string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Give it a name";
  if (trimmed.length > 40) return "Keep the name under 40 characters";
  return nameTaken(trimmed, taken) ? `You already have ${trimmed}` : null;
}

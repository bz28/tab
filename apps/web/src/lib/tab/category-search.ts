/**
 * What the category search lists, and where Enter starts: one pure rule for the picker's screen and its keys.
 *
 * - Nothing typed: Suggested first (the likely ones, `likelyCategories`), then every category A–Z as a tree, then
 *   No category.
 * - Something typed: the categories whose name has it, A–Z, each subcategory under its parent. A parent shown only
 *   for a matching subcategory is context (a label, not a choice: Enter and ↑ ↓ skip it). Then Bring back “x” for an
 *   archived category of exactly that name, or Create “x” when no category has exactly that name.
 * - Enter starts on the exact name you typed (or its Bring back), else the first choice: "gift" with Gifts listed is
 *   Gifts, "travel" with Air travel and Travel is Travel, "coffee" is Coffee, never its parent.
 */
import type { Category } from "@/lib/labels/state";

export type SearchLine =
  | { key: string; kind: "category" | "context"; category: Category; nested: boolean }
  | { key: string; kind: "none" | "bringBack" | "create" };

export function categorySearch(
  categories: readonly Category[],
  needle: string,
  suggested: readonly string[],
): { lines: SearchLine[]; choices: number[]; start: number; exact: boolean; archivedMatch: Category | undefined } {
  const usable = categories.filter((c) => !c.archived);
  const named = (c: Category) => c.name.toLowerCase() === needle;
  const matches = (c: Category) => !needle || c.name.toLowerCase().includes(needle);
  const exact = usable.some(named);
  // Typing the name of an archived category offers it back rather than a duplicate.
  const archivedMatch = categories.find((c) => c.archived && named(c));
  const likely = needle ? [] : suggested.flatMap((id) => usable.filter((c) => c.id === id));
  const lines: SearchLine[] = [
    ...likely.map((c): SearchLine => ({ key: `likely:${c.id}`, kind: "category", category: c, nested: false })),
    ...usable
      .filter((c) => !c.parentId)
      .flatMap((top): SearchLine[] => {
        const kids = usable.filter((c) => c.parentId === top.id && matches(c));
        if (!matches(top) && kids.length === 0) return [];
        return [{ key: top.id, kind: matches(top) ? "category" : "context", category: top, nested: false }, ...kids.map((k): SearchLine => ({ key: k.id, kind: "category", category: k, nested: true }))];
      }),
    ...(!needle ? [{ key: "none", kind: "none" } as const] : []),
    ...(archivedMatch && !exact ? [{ key: "bringBack", kind: "bringBack" } as const] : []),
    ...(needle && !exact && !archivedMatch ? [{ key: "create", kind: "create" } as const] : []),
  ];
  const choices = lines.flatMap((l, i) => (l.kind === "context" ? [] : [i]));
  const exactAt = needle ? lines.findIndex((l) => (l.kind === "category" && named(l.category)) || l.kind === "bringBack") : -1;
  return { lines, choices, start: exactAt !== -1 ? exactAt : (choices[0] ?? 0), exact, archivedMatch };
}

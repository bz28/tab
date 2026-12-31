import { effectiveLabels, nameKey, NEW_YORK, purchaseDate, type CategoryId, type RowId } from "@tab/ledger";

import type { TabState } from "./state";

/**
 * The categories each row most likely is, for the top of the category picker: the bank's guess, then this merchant's
 * last two (its other rows, newest first, by name as `sameName` reads it), each once, only ones still in the picker.
 * Over your whole history, so the server works it out (`screenOf`) for the rows a screen holds: one pass over your rows.
 */
export function likelyCategories(state: TabState, rowIds: Iterable<RowId>): Record<RowId, CategoryId[]> {
  const usable = new Set(state.categories.filter((c) => !c.archived && !c.mergedInto).map((c) => c.id));
  // Each merchant's rows with a category, newest first.
  const byName = new Map<string, { id: RowId; day: string; posted: string; category: CategoryId }[]>();
  for (const r of state.ledger.rows) {
    if (r.removed) continue;
    const category = effectiveLabels(state.ledger, r).categoryId;
    if (!category || !usable.has(category)) continue;
    const key = nameKey(r.name);
    const list = byName.get(key) ?? [];
    list.push({ id: r.id, day: purchaseDate(r, NEW_YORK), posted: r.postedDate, category });
    byName.set(key, list);
  }
  for (const list of byName.values()) list.sort((a, b) => b.day.localeCompare(a.day) || b.posted.localeCompare(a.posted));
  const at = new Map(state.ledger.rows.map((r) => [r.id, r]));
  const out: Record<RowId, CategoryId[]> = {};
  for (const id of rowIds) {
    const row = at.get(id);
    if (!row) continue;
    const recent = (byName.get(nameKey(row.name)) ?? []).filter((x) => x.id !== id).map((x) => x.category);
    const merchant = [...new Set(recent)].slice(0, 2);
    const bank = row.bankCategoryId && usable.has(row.bankCategoryId) ? [row.bankCategoryId] : [];
    out[id] = [...new Set([...bank, ...merchant])];
  }
  return out;
}

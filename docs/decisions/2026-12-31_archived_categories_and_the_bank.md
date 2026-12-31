# New payments never land in an archived category (2026-12-31)

**Decided by:** the categories sub-builder of feat/editing, from the all-flows audit (finding 10), 2026-12-31

## Decision

- **One rule, checked by the write path:** the bank map never points at an archived (or merged) category. Every change and undo is refused if it would leave one (`invalid`, "The bank's Travel lands in Travel, which would be archived: move it to another category first"), so no path can break it.
- **Archive moves the bank's categories in the same change.** When bank categories land in the category being archived, the sheet says "2 bank categories land here. Move them to…" with No category picked; archiving writes the category and the new mappings as one history entry, undone by one Undo. Payments already here keep their category, as with any remap.
- **A parent and the categories under it archive and come back together.** Archiving Food & drink archives Bars and Restaurants with it (and moves the bank categories landing in any of them); Bring back brings all three back. One under an archived parent can't come back alone.
- **Mapping to, or merging into, an archived category is refused** by name, as picking one for a payment already was.
- **Maps from before this rule** (a category archived while the bank still pointed at it) move to No category at the next sync, before its new rows arrive, through the write path as the sync with history (`unmapArchived`); `categories:backfill` does the same at once. No SQL migration: that would change labels without history (rule 2).
- Merge is always pressable ("Pick a category to merge into") and names what it does; Categories opens from Home and the picker; counts say "payments".

## Why

Archiving only flipped a flag. The bank map still pointed at the archived category, so new purchases kept landing in a category the picker can't show, and the screen's select fell back to "No category" while the saved map said otherwise. The cause is the missing rule, not the screen: showing "Trips (archived)" in the select would have been honest but still sent new payments there. With the rule in the write path, the screen can't misreport, because the state it shows can't exist. The sync is the only thing that lands new rows, so healing old maps there, right before rows land, is exactly where it matters.

## Worked example

The bank's Travel lands in Travel. You archive Travel and leave "Move it to" on No category: one entry, "Archived: Travel → Travel; the bank's Travel now lands in No category". Amtrak −$64.00 from Dec 20 still shows Travel. A JetBlue −$180.00 that syncs Dec 28 arrives with no category, in To review. Undo: Travel is back and the bank's Travel lands there again. Had Travel been archived before this rule, the next sync writes "Bank's Travel: Travel → No category" (by the sync) before JetBlue arrives.

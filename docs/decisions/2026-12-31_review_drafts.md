# To review holds drafts, and one Confirm saves them (2026-12-31)

**Decided by:** Ben, Dec 30, 2026 (from the To review click-through audit); built by the review-drafts PR's builder.

## Decision

A card's answer in To review is a **draft**: saved on the server for that row (`review_drafts`), never a label. Next, Back, Skip and jumping move freely; nothing counts, no history is written and Home's numbers don't move. Once every card is drafted (or whenever you press **Confirm N**), the summary lists each draft by what it does, with what confirming changes in your spend and what each person owes. **Confirm** sends the drafts you keep through the one write path as one batch in one transaction, one history entry per card. Untick a line and it stays drafted. Undo after that is the usual undo, from each payment's history.

Category is a fixed row on every card and part of the draft. The queue (a column on a laptop, the counter's sheet on a phone) lists only what's left (to do, drafted, look again); a confirmed card folds out of it. One count, the queue's length, is shown in the header, on Home's bar and on the laptop's To review badge.

## Why

The confusion all came from one root: **a review answer and a counted fact were the same thing.** Picking a category counted a card done while it stayed on screen; totals moved mid-run; a run of Enters quietly rewrote money and the end screen couldn't say what. Separating them by data (drafts aren't labels) fixes all of it at once and leaves the five rules as they are: rows untouched, one write path with history (drafts don't pass through it until Confirm, and write no history), sums checked at Confirm.

- **On the server, per row, never adjusted.** A draft stores the answer (the write path's own `Change`, integer cents) and the row as it was then: its amount, and a fingerprint of what you'd decided about it (labels, review mark, pair, links from it). Each read checks it (`draftStatus`): labels saved elsewhere or a new bank amount ask you to **look again** ("changed from $34.00 to $36.00") and the draft waits out of Confirm until you press Next on it; a dropped, paired or already-answered row drops the draft. Tab never adjusts one on its own. The sync moves a draft to the row that replaces its own, exactly where it moves labels (`carryLabels` → `carryDrafts`).
- **One batch, the same as one by one.** Confirm reuses the sync's batched write (`applyUnits`, generalized from #21's `applyChanges`): each card is a unit (its answer, then its category) planned on what the units before it left, with one entry each; the whole-state checks run once, and if the result would break a rule each unit is checked alone, so only the bad one is refused. Order: matches and pending picks, then spending (it makes shares), then money in (it links them), so a payback that links a share only a drafted split makes finds it made.
- **A card sees the other drafts.** A money-in card is worked out on your state with the other cards' drafts planned on top (`draftedState`, the write path's own `plan`): Alex's payment offers the share a drafted split gives him, and not one another drafted payment already took. That's display only; Confirm checks everything on the server.
- **Next is instant, and the screen shows what the server holds.** A draft counts nowhere, so nothing waits on it: the store shows it at once and sends it in the background, in order. The drafts on screen are the server's copies with the saves still on their way laid over them; when one comes back it leaves that overlay (saved: the server's copy now; refused: never was), and one whose reply was lost is read back from the server. So the summary's words are always the drafts Confirm will write. A background refresh waits while any is on its way.
- **No smart suggestions beyond what's live.** The same suggestion rules as before (`suggestSplits`, `suggestPayback`); nothing new is guessed.

## Worked example

Los Tacos No. 1 −$90.00: Alex is pre-ticked; tap Sam and Next drafts "Los Tacos No. 1 → you $30.00 · Alex $30.00 · Sam $30.00". Jordan Lee −$30.00: pick Gifts, Next drafts "Jordan Lee → just you · Gifts". Alex Chen +$150.00: his drafted $30.00 Los Tacos share is ticked with his older ones; Next. Home still shows the same Your spend, with "3 drafted, not counted until you confirm". The summary says "Your spend in December 2026 $545.15 → $485.15". Untick Jordan and Confirm 2: two history entries, the split first; Jordan stays drafted and shows on your phone, where Confirm 1 saves it.

# Answers not saved yet show everywhere, and the action is Save (2026-12-31)

**Decided by:** Ben, Dec 31, 2026 (the product pass's Batch 1: "confirmation isn't intuitive"); built by the save-drafts PR's builder.

> **Superseded in part on 2026-12-31** by [One Save](2026-12-31_one_save.md): every Save button saves in one tap (none opens the summary first), and Undo stays on what it saved until you go on, not 5 seconds.

## Decision

To review's answers stay drafts that count nowhere until you save them ([the drafts decision](2026-12-31_review_drafts.md) is unchanged). What changes is that they're never invisible, and the action says what it does:

- **One app-wide bar** while any answer waits: "13 answers not saved yet · **Save**", above the tabs on a phone and at the top of the screen on a laptop. The words open To review where you left off; Save opens the summary (`/review?summary=1`). Not on To review (its header has Save N) nor on Home (its review bar leads with "13 not saved yet · 17 to do", Save and Resume). The laptop sidebar says "13 not saved" under To review.
- **The payment shows its answer**, never different numbers: Activity's row has a tag "Not saved yet: split 2 with Jordan (you $24.00 · Jordan $24.00)"; its own screen says "You answered: …" with **Save** (just this one, through the same Save as the summary) and **Discard**; a person's page says "2 answers about Alex not saved yet · Save".
- **Confirm is Save**, everywhere: "Save N", the ink button in the card's header from the first answer; "drafted" is "not saved yet" on screen.
- **The summary**: every line names its payment's amount and day ("Jordan Lee −$30.00 · Dec 11 → just you"); Save stays at the bottom of a phone's screen; "26 saved" has **Undo** for 5 seconds.
- **Save's Undo puts the batch back as it was before Save**: one transaction undoes every entry that Save wrote, newest first, each a new undo entry (all or nothing: if any changed since, none is undone, and it says why), and puts each answer back as a draft, only for rows those entries were about. One history entry per card stays.

## Why

The missing fact was "these aren't saved", and it was said only on the review screen. Ben drafted a split, left, and found nothing in Activity. Of the four options weighed in the product pass:

- **Save per card** would kill moving freely and the batch summary (#26's whole point).
- **Saving when you leave** saves without asking, the thing drafts exist to prevent.
- **Showing drafted numbers** (greyed values on every money screen) puts two truths on every screen, and every total would have to say which one it is.
- **The bar and a mark on the payment** say the one missing fact wherever you look, save nothing on their own, and leave every number as saved. It's the smallest change that removes the confusion at its root: the drafts were invisible, not wrong.

Undo restores the answers, not just the labels: Undo of Save should land exactly where you were before pressing Save, with the 26 answers you made still there to fix or save again, rather than throwing them away. The undo runs through the write path (`undoAllIn`: the same `undoEntry` as one undo, planned in memory one after another, written once) so it keeps rule 2: every change, an undo included, writes history.

On a phone, what sits above the tabs (the end of the page, a sheet's footer, a notice) is placed from one CSS number, `--bottom-bars`, which grows while the bar shows, so nothing hides behind it and no screen needs its own case.

## Worked example

Lilia −$48.00: tick Jordan, Next. Close lands on Home: Your spend is still $545.15, and the review bar reads "1 not saved yet · 16 to do" with Save and Resume. Activity shows the bar "1 answer not saved yet · Save" and Lilia's tag "Not saved yet: split 2 with Jordan (you $24.00 · Jordan $24.00)". Jordan's page: "1 answer about Jordan not saved yet". Save → the summary: "Lilia −$48.00 · Dec 18 → split 2 with Jordan (you $24.00 · Jordan $24.00)", Save 1 → "1 saved · Undo". Undo: Your spend is $545.15 again, and the answer is back, not saved yet.

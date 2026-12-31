# How the bank sync decides (2026-12-29)

**Decided by:** the PR 5 builder, 2026-12-29

## Decision

- **Pending to posted.** When the bank names the pending row a posted row replaced, labels move to it. When it doesn't, the plan's rule (same account, same merchant, posted 0 to 5 days later, the pending amount up to 35% more) pairs them only when the match is unique **both ways**: the posted row has one candidate and that pending row has no other posted candidate. Anything else waits for you to pick, worked out from the rows each time rather than stored.
- **Start date.** "Before Tab" means dated (purchase day, else posted day) before the day of your **first** connection, in New York time. A bank you add later doesn't push the date forward.
- **Disconnect.** Plaid's access is revoked first, best effort: since Dec 30 a failure there (Plaid down, a token Tab can't read) is logged, Tab disconnects anyway, and a revoke Plaid couldn't take is retried daily ([A login's state](2026-12-30_login_state.md)). Keep history: the item stays, its token is cleared. Delete history: `delete_plaid_item_history` removes the item's rows and everything on them. The app role can't delete rows (rule 1), so the function runs as the owner, and refuses any item that isn't the signed-in user's.
- **A row Tab can't read** (an amount that isn't whole cents, or no currency) is stored as sent, marked `needs_attention`, kept out of every total, and named on Accounts; the rest of the sync goes on and the cursor moves. Never rounded. (Orchestrator, 2026-12-29.)
- **Venmo's instant transfer fee lands in Fees** whatever Plaid's category says (its sandbox says general services): the row is filed under `BANK_FEES`, mapped to Fees unless you mapped it yourself. (Orchestrator, 2026-12-29.)
- **Labels move through the write path** as a `carryOver` change (actor `sync`; `user` when you pick), in the sync's own transaction (`changeIn`). You can only ask to move labels off a pending row the bank dropped; the sync may also move them from an old version to its new one.

## Why

Ties go to you (rule 5): a pending row two posted rows could claim is as uncertain as a posted row with two pending candidates. Revoking first means a failed call leaves you exactly where you were. Computing the open questions from the rows means they can't go stale when you or the bank change something.

## Worked example

Lilia's -$40 is pending on Sapphire, split with Alex. Two days later Chase drops it and sends -$48 from "LILIA" with no pending id. One pending row matches, and no other posted row claims it, so the split moves to the -$48 row. Had Ben had two -$40 pending Lilia charges that week, the -$48 row would sit in To review asking which one it was.

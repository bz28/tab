# I covered it, from a person's page

**Decision** (Ben asked, Jan 1, 2027)

- A person's page has two buttons side by side: **Paid me back** and **I covered it**. I covered it opens "You're covering Sam": an amount, the same list of their shares as Paid me back · Another way ("Covers their oldest shares first, or tick which"), and one line that says what will happen before you save: "$50.00 moves into your spend · Sam owes you $50.00 after".
- It saves as the existing **On me** settlement, one on each share the amount reaches. No new kind of settlement: the ledger, the totals, the person card's On me tile and a share's own sheet already understand On me. One change (`onMeFor`), so one history entry and one Undo, however many shares it reaches.
- How an amount spreads over someone's shares is **one function**, `spreadOver` in `packages/ledger/src/links.ts`: over the shares in order (oldest first, or the ones you ticked, in the order ticked), each up to what it has open. Paid me back · Another way (`paidAnotherWay`) and I covered it (`onMeFor`) both call it, so they can never spread the same amount two ways; a random-amount test pins that they match.
- What they owed **before Tab** can't be on you (it has no purchase to count in your spend; `onMe` already refused it). Oldest first skips it, ticking it isn't offered, and the sheet says it stays. With nothing left on a purchase, the button isn't shown.
- Its words never say they paid you: it's "You're covering Sam", "You covered $50.00 for Sam", and On me in their history.

**Why.** On me lived only in one share's sheet, behind a purchase, where a first-time user doesn't look; on the person's page, where you think "I'll just cover Sam", there was nothing. Reusing On me (rather than a new kind) keeps one meaning for "their share is now your spend" everywhere. Sharing the spread with Another way keeps "oldest first, or tick which" one rule.

**Worked example.** Sam owes $100.00: Ticketmaster (Dec 2) $70.00 and Carbone (Dec 6) $30.00. I covered it, $50.00, Save. Ticketmaster gets an On me of $50.00 ($20.00 of $70.00 still open); Carbone is untouched. Your spend goes up $50.00, paid for others down $50.00, total paid doesn't move; Sam owes you $50.00; his card's On me reads $50.00. Undo: all of it back, in one step.

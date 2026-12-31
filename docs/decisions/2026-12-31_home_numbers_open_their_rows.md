# Home's numbers open exactly their rows; a friend's Venmo username is a change

**Decision** (Ben's brief and the Dec 30 flows audit, finding 11; built Dec 31, 2026)

- Your spend, Total paid, Paid for others and Pending each open Activity listing exactly the rows that number adds up (`?counts=yourSpend`), under a line naming the number, the period and what it means, with the same amount. A category line opens the rows whose your spend is in it; No category and Other open the rows in the groups they hold (`?groups=…`). Other is tappable like every line.
- What a row adds to each total is one function in `packages/ledger` (`rowTotals`). `totals` adds it up; Activity's filter keeps a row when it adds something (`addsTo` ≠ 0). The No category filter uses it too, in place of its own copy.
- Remind shows for everyone who owes you; without a Venmo username, "Add Venmo username" sits in its place and opens that field on their page. Setting it is a change through the one write path (`setVenmoHandle`, on the person's slot), with history and Undo. Usernames are checked by one function (`venmoUsername`) that the request link uses too.
- People lists everyone most owed first, as Home does.

**Why.** Before, all three numbers opened the same unfiltered month, and Activity's No category filter had its own idea of what adds to your spend. A number and its list worked out separately drift as soon as either changes (on me, a refund, a pending charge, a row from before Tab with no category). One per-row definition, which the totals themselves are built from, makes the list and the number the same sum by construction; a random test (P30) checks it over 2,000 ledgers. The Venmo username lived only in the database: no screen could set it, and it skipped history, so Jordan's Remind was silently missing.

**Worked example.** December: Tickets $180 split three ways (you $60), tacos $60 with Alex ($15 of his share on you), a $20 refund, a $40 pending bar tab. Your spend is $60 + $15 − $20 + $40 = $95.00. Tapping it lists exactly those four rows: "Your spend in December 2026: $95.00 · your share of these payments". Paid for others ($120 + $45 = $165.00) lists only Tickets and tacos. Pending lists only the bar tab, $40.00. Jordan owes $20 and has no username: Home shows "Add Venmo username"; you type "@jordan-lee-example", Save, and Home shows Remind.

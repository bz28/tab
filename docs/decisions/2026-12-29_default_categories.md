# Starting categories, mapped from Plaid's (2026-12-29)

**Decided by:** the first-real-data builder agent, from Ben's brief, 2026-12-29

## Decision

Every user starts with Tab's categories: Food & drink (Restaurants, Groceries, Coffee, Bars), Transport (Rides, Gas, Transit, Parking), Shopping, Entertainment, Travel, Bills & utilities (Rent, Utilities, Phone & internet, Insurance, Loan payments), Health, Personal care, Home, Services, Taxes & government, Fees, Gifts, Income. Plaid's categories are mapped to them: its finer category (`personal_finance_category.detailed`, read from the row's raw JSON) where it splits better (FOOD_AND_DRINK_COFFEE → Coffee), its main one otherwise (FOOD_AND_DRINK → Food & drink). Transfers to people aren't mapped: they're yours to file. The whole list is `apps/web/src/lib/labels/default-categories.ts`.

It's one change, `addDefaultCategories`, through the write path as the sync, with history, made once per user: at sign-up, and at the first sync for anyone who signed up before (Ben's next sync). If it has ever run for you, it never runs again, so renaming, merging, archiving or undoing it sticks.

It never goes over yours: a category you have by that name is used as it is (archived: nothing lands in it), and a bank category already mapped stays mapped, with every finer one under it. Untouched rows take their category from the map; labeled rows keep yours. Remapping later works as before: new rows move, rows already here keep theirs.

## Why

With no categories every row read "No category", and Plaid already knows a coffee from a grocery run. Running once (not "fill in what's missing") is what keeps a starting category you deleted from coming back.

## Worked example

Ben's 658 FOOD_AND_DRINK rows: the coffees land in Coffee, the restaurants and fast food in Restaurants, the rest in Food & drink. Had he mapped FOOD_AND_DRINK to "Eating out" first, all of them would stay in Eating out.

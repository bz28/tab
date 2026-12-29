# Screen tests check layout, not pixels (2026-12-28)

**Decided by:** the PR 7 builder agent, 2026-12-28

## Decision

The Playwright screen tests (J8, and the harness J1–J7 build on) run every screen at phone size (an iPhone 13's screen, touch) and laptop size (1280×800). Each test fails on a console error, on anything wider than the screen, on the wrong tab being current, or on a missing control. Each test also saves a full-page screenshot to the test report, and `UPDATE_DESIGN_SHOTS=1` writes them to `docs/design/` for PR descriptions (every file there except `before-*`, which are one-off shots of a screen as it was before a PR changed it). They do **not** compare screenshots pixel by pixel.

Light and dark follow the phone or laptop's own setting; there is no switch in the app.

## Why

Pixel comparisons fail whenever fonts render a hair differently, and they do between a laptop, this build machine and GitHub's runners. A check that fails for no real reason gets ignored. Layout checks fail only when something a person would notice is broken, and the saved screenshots still let a reviewer see every screen.

## Worked example

The Accounts screen on a phone: the test opens it, checks the bottom bar sits on the bottom edge with Accounts current, checks nothing scrolls sideways, and saves `accounts-phone.png`. If a long account name like "Chase Sapphire ··4821" pushed the page wider than 390px, the test fails.

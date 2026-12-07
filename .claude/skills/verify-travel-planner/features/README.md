# Travel Planner verification map

This folder is the maintained source for verifying Travel Planner's user-facing behavior. Read this index before you drive the app, then use the matching feature file as the recipe.

## Baseline preconditions

- `$V up` then `$V doctor` prints `doctor: healthy` (`V=.claude/skills/verify-travel-planner/scripts/verify.sh`).
- The web origin is `http://localhost:3001`. Never use :3000, which belongs to another project.
- The dev DB holds the 4 seed trips (`tokyo-winter`, `japan-spring`, `khao-yai`, `koh-larn`). If a recipe's seed fact is wrong, the user has edited the data. Report it, and don't reseed without approval.
- A DevTools MCP page with `emulate` viewport `390x844x3,mobile,touch`, and `window.innerWidth` = 390.
- Signed in through `/login`, or switched with the dev strip `ทดสอบเป็น <Name>`.

## Driving conventions

- Prefer accessible names (Thai `aria-label`, button text, headings) over CSS or coordinates.
- Trip pages live under `/trips/<tripId>`. The bottom nav `เมนูหลัก` has links `ทริป` `แผน` `สถานที่` `ค่าใช้จ่าย` `สรุป`.
- Prefix all created data with `verify-` and delete it through the UI before `$V down`.
- After a Server Action, wait for the resulting text to appear. Don't sleep.

## Proof and skip reporting

- Save `take_snapshot` before and after the action, plus a `take_screenshot` of the result, both with `filePath` in the evidence dir.
- A mutation needs a read-only second view: `curl -b "$($V login <id>)" http://localhost:3001/api/...` saved as JSON.
- Name each artifact `<feature-id>-<step>` in the run's `evidence/` dir.
- Report an unreachable entry point with the attempted action and the unmet precondition. Don't report it as verified through another path.

## Feature entry contract

Each file has an H1 and one paragraph on the user-visible behavior, then four H2s in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with chrome-devtools`, `Gotchas`.

## Features

- [Sign in and switch User](./sign-in.md): dev sign-in, the User switcher, and redirects when signed out.
- [Trips list and trip home](./trips.md): the trips list, the trip home cards, and the bottom nav.
- [Checklist](./checklist.md): group and personal items, adding, ticking, and deleting.
- [Plan and route](./plan-route.md): day-by-day plan, the multi-city route (`ภาพรวม N วัน`), and lodging nights.
- [Expenses and balances](./expenses.md): adding an expense, splitting, and money figures that agree across screens.

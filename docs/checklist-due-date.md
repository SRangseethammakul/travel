# Checklist Item Due Date — task list

Add an optional Due Date to each Checklist Item, both group and personal.

Read first: `CONTEXT.md` (Checklist Item, Due Date), `docs/api/API.md` (B35–B36), `docs/db/schema.md` (2.11)

**Order:** 1 Schema → 2 Backend → 3 API QA → 4 Frontend → 5 App QA.
Phases 3 and 4 can run at the same time once phase 2 is done.

Text in Thai below is the exact UI copy. Do not translate it in the app.

---

## Decisions (apply to every phase)

- The field is `dueDate`, a `YYYY-MM-DD` string with no time. No Due Date means **the key is absent** (never store `null`).
- Any date is allowed, including past dates and dates after the trip. Changing the trip's dates does not move `dueDate`.
- **Exception, date sheet only:** a year of 2400 or later is treated as a Buddhist year typed by mistake. The sheet shows an error asking for the CE year and does not save. The API does not check this.
- **Permissions:** group items = owner / editor only; personal items = the item's owner (any role). Viewers can still tick group items as before.
- **Overdue** = not done and `dueDate` is before today in Asia/Bangkok. It is computed for display and never stored.
- The item order does not change. Template items and suggestions have no Due Date.
- **Out of scope:** reminders (push / LINE), sorting by date, a date field in the add bar, a full item edit sheet, changing who may assign items.

---

## Phase 1 — Schema (agent: `mongo-schema-designer`)

Edit `docs/db/schema.md` only. No code changes.

- [x] 1.1 Add `dueDate?: string` to the `checklistItems` shape (2.11), noting that no Due Date means no key
- [x] 1.2 Add `dueDate` to the `$jsonSchema` (same `YYYY-MM-DD` pattern as `Trip.startDate`); not in `required`
- [x] 1.3 Confirm no new index is needed: no query filters or sorts by `dueDate` (A15 already loads the whole trip's list)
- [x] 1.4 State that no migration is needed: existing documents pass the new validator, and `ensureSchema` runs `collMod` when the server starts
- [x] 1.5 Add `ChecklistItem.dueDate` to the table of differences from SPEC if it is still needed (2.9 updates SPEC)

**Done when:** the backend can use the shape and validator without making further decisions.

## Phase 2 — Backend (agent: `backend`)

- [x] 2.1 `src/schemas/models.ts`: `ChecklistItemDoc.dueDate: IsoDate.optional()`
- [x] 2.2 `src/db/validators.ts`: `dueDate: isoDate` in `checklistItems`
- [x] 2.3 `src/schemas/checklist.inputs.ts`: B35 accepts `dueDate?` (a date); B36 accepts `dueDate?` (a date, or `null` to clear)
- [x] 2.4 `src/services/checklist.service.ts` `create`: store `dueDate` when sent
- [x] 2.5 `update`: a date → `$set`, `null` → `$unset`, not sent → leave the current value alone
- [x] 2.6 `update`: on a group item, a body containing `dueDate` (including `null`) requires owner / editor, otherwise `403`. A viewer sending `{ done, dueDate }` together gets `403` for the whole request and the item is not ticked
- [x] 2.7 Activity: changing a group item's date uses the existing text `แก้ไขรายการเช็คลิสต์ "…"`; personal items write no Activity
- [x] 2.8 Tests in `src/routes/phase5.test.ts` and `src/db/schema.test.ts`: create / set / change / clear, viewer `403`, viewer can set their own personal item, invalid date `400`, validator rejects a bad format
- [x] 2.9 Docs: `docs/api/API.md` (B35 and B36, both body and role) and `docs/design/SPEC.md` (the `ChecklistItem` model and the rules in the checklist section)

**Done when:** `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build` pass in `backend/`, and the dev server on `:4000` is still running.

## Phase 3 — API QA (agent: `qa-api`)

Add tests to `backend/src/qa/checklist.p45.qa.test.ts` and results to `docs/qa/api-report.md`. Do not fix backend code.

- [x] 3.1 Permission to set and clear on a group item: owner / editor / viewer / not in the trip / signed out
- [x] 3.2 Personal items: the item's owner can do it in any role; everyone else, including the trip owner, gets `404`
- [x] 3.3 Must return `400`: `2026-02-30`, `5/12/2026`, a date with a time, `""`, a number; `null` in `POST` must also return `400`
- [x] 3.4 Must be accepted: a past date, a date after the trip, `2028-02-29`
- [x] 3.5 After clearing, the key is gone from the response and from `GET`; clearing again is not an error
- [x] 3.6 Ticking, unticking and changing the assignee do not remove `dueDate`
- [x] 3.7 A viewer sends `{ done: true, dueDate }` → `403` and `done` does not change
- [x] 3.8 Changing the trip's dates (PATCH trip) leaves `dueDate` unchanged
- [x] 3.9 Activity: a group change writes one entry; a personal change writes none
- [x] 3.10 Regression: all existing checklist tests pass

**Done when:** every task has a pass / fail result, and bugs sent back to `backend` are fixed and re-tested.

## Phase 4 — Frontend (agent: `frontend`)

### Data and logic
- [x] 4.1 `src/lib/api/types.ts`: `ChecklistItem.dueDate?: ISODate`
- [x] 4.2 `src/lib/api/checklist-actions.ts`: an action to set / clear the date (B36 `{ dueDate }`, `null` clears)
- [x] 4.3 `src/lib/checklist.ts`: pure functions for an item's state and label, and for counting overdue / due today; take `today` as an argument (call `todayISO()` from `lib/date.ts` on the server)
- [x] 4.4 New tests in `src/lib/checklist.test.ts`: yesterday / today / tomorrow / done / no date / another year

### Checklist page

| State | Label | Colour |
| --- | --- | --- |
| Upcoming | `ภายใน 5 ธ.ค.` | `ink-muted` |
| Due today | `วันนี้` | `todo` |
| Overdue | `เลยกำหนด 5 ธ.ค.` | `danger` |
| Done | `ภายใน 5 ธ.ค.` | always `ink-muted` |
| No date, can edit | `+ กำหนดวัน` | `ink-muted` |
| No date, cannot edit | not shown | — |

If the date is not in the current year, add the Buddhist year, e.g. `ภายใน 5 ม.ค. 2570`.

- [x] 4.5 `ChecklistView.tsx`: a date button under the item's text. The text is currently **inside** the tick button, so rearrange the row to keep the date button outside it (no nested buttons). Tapping the date must not tick the item
- [x] 4.6 A done item can still show "เสร็จโดย …" alongside its date
- [x] 4.7 A `BottomSheet` like the assignee one: `input type="date"` with no min / max, a "บันทึก" button, a "ล้างวันที่" button (only when a date is already set), and "ยกเลิก"
- [x] 4.8 When `canEdit` is false, show the date as plain text that cannot be tapped
- [x] 4.9 Accessibility: the `aria-label` includes the item's name and date, tap targets are at least 44px, and the state is readable from the text, not from colour alone
- [x] 4.10 If saving fails, show the error while the sheet is open and keep the sheet open
- [x] 4.11a Reject a year of 2400 or later in the date sheet: show `ใส่ปีเป็น ค.ศ. เช่น 2026 แทน 2569` inside the sheet and do not save (2399 is accepted)

### Trip page
- [x] 4.11 `ChecklistCard`: a line `เลยกำหนด 1 · วันนี้ 2` counting unfinished items: all group items plus the Current Member's personal items. Hide a part when it is 0, and the whole line when both are 0

**Done when:** `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build` pass in `frontend/`, the screens have been checked at 390px wide, and the dev server on `:3000` is still running.

## Phase 5 — App QA (agent: `qa-senior`)

Test in the browser at mobile width and write results in `docs/qa/app-report.md`. Do not fix code.

- [x] 5.1 Owner / editor: set → change → clear the date on a group item; values are correct after a reload
- [x] 5.2 Viewer: sees group dates but cannot edit them, can still tick, and can set dates on their own personal items
- [x] 5.3 Two people: one sets a group date and the other sees it after a reload; personal item dates never show to anyone else on the checklist page, the trip card or Activity
- [x] 5.4 Labels and colours match every state in the phase 4 table; ticking an overdue item removes the red, and unticking brings it back
- [x] 5.5 Time boundary: between 00:00 and 07:00 Thai time (still yesterday in UTC), "วันนี้" is correct. If the browser clock cannot be changed, confirm it from the unit tests and say so in the report
- [x] 5.6 The numbers on the trip page card match the checklist page, and the line disappears when nothing is overdue or due today
- [x] 5.7 Tapping the date button does not tick the item, and tapping the text still does
- [x] 5.8 Layout: 120-character text + assignee + date does not overflow at 390px or on iPad
- [x] 5.9 Regression: add / delete / assign / new category / suggestions

**Done when:** no high-severity bugs remain open, and fixed bugs have passed a re-test.

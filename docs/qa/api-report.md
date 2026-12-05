# API QA report — phases 1–3 (+ early money tests)

Last run: 2026-11-12 · Owner: qa-api (phases 1–3). Phases 4–5 (money, checklist, documents, OAuth) are now owned by a second QA pass → `docs/qa/api-report-phase4-5.md` (BUG-B<n>). Money tests written before that split are kept here (BUG-2, BUG-3) and no more were added.

## Scope

- **Scope note:** the checkboxes in `first-backend.md` don't match what is built. Only a few items are ticked (phase 1 setup/config/schemas/money domain, phase 2 "route + shape alignment"), but `app.ts` mounts every router from phases 1–5. Scope was taken from the mounted routes, limited to phases 1–3 after the split.
- Covered: auth (401), non-Member → 404 on every trip endpoint, pending/removed Member = non-Member, viewer 403 on every write, editor 403 on owner-only actions, error shape + Thai message, trips CRUD + delete cascade, Members (add / role / remove / last owner / Outstanding ≠ 0 / soft remove + no rejoin), invites (1d/7d/never, reset), Join preview, Claim (incl. concurrent Claim race), approval flow, Places (filters, CRUD, role matrix, transit-endpoint 409), Areas, Tags (owner-only edit, delete removes from every Place, suggest), Plan (sorting, multi-day add, transits, Hops, role matrix), City Legs, Activity per write for phases 2–3.
- Also (before the split): Expenses (validation, splitting, role matrix, balances after add/edit/delete) and Settlements (state machine, roles, races, Tokyo end-to-end).
- Live stack smoke (read-only curl, Docker MongoDB 9.0.8): health, 401, non-Member 404, editor 403 on invite, Tokyo balances, B22 usage path, plan sort, malformed JSON. All matched the memory-server results (mongodb-memory-server uses mongod 8.2.6). No behaviour differences seen between the two. No live data was changed, so no re-seed was needed.

## Results

Tests in `backend/src/qa/`: `auth.qa.test.ts`, `members.qa.test.ts`, `places-plan.qa.test.ts`, `expenses.qa.test.ts`, `settlements.qa.test.ts` (+ `qa-helpers.ts`).
`npm test`: 419 tests, **414 passed, 5 failed** (all 5 are the bugs below). `npm run lint` and `npx tsc --noEmit` pass.

## Bugs

### BUG-1: calendar dates are only checked with a regex, so impossible dates are stored — FIXED
- **Fixed (backend):** `schemas/common.ts` `IsoDate` = `z.iso.date()` (real calendar days, leap-year aware); `LocalDateTime` now also rejects impossible dates and hours/minutes (e.g. `25:99`). Applies to every field that uses them.
- Severity: medium (wrong status; bad data in the Expense list grouping and trip day count)
- Endpoint: `POST /api/trips/:tripId/expenses` as editor; `POST /api/trips` as any signed-in User (also any other `IsoDate` field, e.g. `PATCH` trip, Expense `date`)
- Expected: 400 `{ error }`. first-backend.md "Schema": วันที่ปฏิทินเป็น string `YYYY-MM-DD`. API.md Conventions: Dates are `ISODate`. `2026-13-45` and `2027-02-30` are not calendar dates.
- Actual: `201` with `"date":"2026-13-45"`; `201` with `"startDate":"2027-02-30"` (`schemas/common.ts` `IsoDate` = `/^\d{4}-\d{2}-\d{2}$/`)
- Test: backend/src/qa/expenses.qa.test.ts:183, backend/src/qa/members.qa.test.ts:93

### BUG-2: concurrent "report transfer" requests create two open Settlements for the same pair — FIXED
- **Fixed (backend):** new unique partial index `settlements_open_pair` `{ tripId, fromId, toId }` where `status: 'sent'`; `POST /settlements` maps E11000 to `409 already_sent`. Built by `ensureSchema` at startup (live DB checked: no existing duplicates). Still rests on the undecided "one open Settlement per pair" rule (spec question 7).
- Severity: high (money: the payer can be credited twice)
- Endpoint: `POST /api/trips/:tripId/settlements` as editor (Ploy → Act)
- Expected: one `201`, the rest `409 already_sent`. This is the backend's own interim rule ("one open transfer per pair", `settlement.controller.ts`), and first-backend.md asks for conditional writes on every Settlement step. The concurrent-Claim race is handled the same way.
- Actual: `[201, 201, 409, 409, 409]`: two `sent` Settlements of ฿5,150 each. The check (`findOpenSettlement`) and the `insertOne` are separate steps with no unique index. If Act confirms both, Ploy's Outstanding becomes +฿5,150.
- Test: backend/src/qa/settlements.qa.test.ts:94 (10 rounds × 5 parallel requests; fails in round 1–2 every run)
- Note: phase 4 is now with the other QA agent. Hand this over / cross-reference as needed.

### BUG-3: Suggested Transfer loses its open Settlement after a partial transfer — FIXED
- **Fixed (backend):** `balancesView` matches the non-confirmed Settlement by payer → receiver pair, not amount (unambiguous because of `settlements_open_pair`). Note: the frontend mock (`frontend/src/lib/api/queries.ts`) still matches by exact amount.
- Severity: medium (wrong shape → UI shows "ยังไม่โอน" while a transfer is waiting for confirmation, and re-reporting gives 409)
- Endpoint: `GET /api/trips/:tripId/balances` as any Member
- Expected: API.md A14 says `transfers` come "each with the matching non-confirmed Settlement if one exists". After Ploy reports ฿1,000 of her ฿5,150, the Ploy → Act transfer should carry that `sent` Settlement.
- Actual: `settlement: null`. `balancesView` matches only when `s.amount === t.amount`.
- Test: backend/src/qa/settlements.qa.test.ts:224
- (Also listed as spec question 6: "matching" is not defined for partial amounts.)

### BUG-4: B22 tag usage endpoint does not exist at the documented path — FIXED (docs)
- **Fixed (docs):** the frontend calls `getTagUsage(userId): Record<ID, number>` (`frontend/src/lib/api/plan-queries.ts`), which is what `GET /api/me/tags/usage` returns. API.md B22 and docs/db/schema.md were updated to that route; the QA test at places-plan.qa.test.ts:159 now expects `{ [tagId]: count }`.
- Severity: medium (route/shape differs from the contract)
- Endpoint: `GET /api/me/tags/:tagId/usage` as the tag owner
- Expected: `200 { places: number }` (API.md B22, docs/db/schema.md B22)
- Actual: `404 {"error":{"code":"not_found",...}}`. The backend instead serves `GET /api/me/tags/usage` → `{ [tagId]: count }` for all my tags. The change isn't recorded in any doc. Confirmed on the live stack too.
- Test: backend/src/qa/places-plan.qa.test.ts:159

## Spec questions (documents disagree or are silent)

1. **first-backend.md checkboxes are stale:** most phase 1–5 items are unticked but implemented and tested. Tick them, or say which ones are not done.
2. **Area rename/merge role:** API.md B23 says `editor+`; first-backend.md "สิทธิ์" says owner only. The backend follows first-backend.md (higher precedence), which is correct. API.md should be updated.
3. **"Every write adds an Activity" vs. writes with no trip or private writes:** Tag create/rename/delete (`/api/me/tags`) adds no Activity, even though deleting a Tag changes Places in every trip. Personal checklist changes and `DELETE` trip add none either. Decide whether these are exceptions.
4. **Viewer visibility of balances:** SPEC "ดูอย่างเดียว: ดูแผนและยอดของตัวเอง" (own balance) vs first-backend.md "viewer: อ่าน" (read). The backend returns every Member's balances, Expenses and summary to viewers.
5. **Viewer as receiver:** the rules say viewers may only *report* Settlements as payer, and say nothing about confirming money they receive. The backend lets any receiver confirm, viewers included. That seems necessary, but it should be written down.
6. **Partial / off-suggestion transfers (B32):** API.md open question proposes "any amount up to their Outstanding". The backend also accepts a transfer to a Member who is owed nothing (e.g. Ploy → Mint while Mint's Outstanding is 0). Once confirmed, that pushes Mint negative. Also define how `transfers[].settlement` matches a partial Settlement (BUG-3).
7. **One open Settlement per pair:** still undecided in first-backend.md ("ยังไม่ตัดสินใจ"). The backend enforces it, but not atomically (BUG-2). If kept, a unique partial index `{ tripId, fromId, toId }` where `status: 'sent'` is what schema.md already suggests.
8. **`TripDocument.fileKey`:** `frontend/src/lib/api/types.ts` includes it, but the backend view omits it, rightly, because files must only be reachable via signed URLs. types.ts should drop it. (Phase 5, for the other QA pass.)
9. **Extra response fields:** Member responses include `status`, `createdAt` (and `claimedAt` after a Claim); `GET /api/join/:token` adds `requireApproval`; `POST /api/join/:token` returns `200`, not `201`. All harmless, but not in types.ts or API.md.
10. **Plan days after changing trip dates:** `PATCH` trip can shorten the trip. City Legs are re-checked against the new length, but Plan Items are not. Nothing says what should happen to Plan Items beyond the new last day.

## No coverage yet (phases 1–3)

- `GET /api/trips?tab=` against a fixed clock (the server uses the real date; only the upcoming/past split is checked).
- Place grouping (`?group=area|type`) response shape, which has no type in types.ts.
- Activity paging (`before`, `limit`) and `POST /activity/read`. These are phase 4, now with the other QA pass.
- Phase 1 schema validators / indexes (`db/schema.test.ts` covers them; not re-tested black-box).
- Rate limiting and security headers (phase 5).

## Personal Expenses (B44–B47) — 2026-11-13

Owner: qa-api (task T3 in `wondrous-dancing-torvalds.md`). Sources: API.md "Personal Expenses (ค่าใช้จ่ายส่วนตัว)", CONTEXT.md "Personal Expense", docs/db/schema.md Personal Expense section.

**Tests:** `backend/src/qa/personal-expenses.qa.test.ts`, 56 tests, **56 passed**. Full `npm test`: 29 files, 639 tests, all passed. `npm run lint` and `npx tsc --noEmit` pass.

**Covered:**
- Shape: `id` (not `_id`), `tripId`, `ownerId` = Current Member, `currency: 'THB'`, `baseAmount = amount`, `YYYY-MM-DD` date, ISO `createdAt`, `updatedAt` only after PATCH, no `note` key when unset, no payer/Shares/slip. POST 201, PATCH 200, DELETE 204 with an empty body. A second DELETE → 404.
- Sort: by `date`, then `createdAt` (same-day records stay in insert order).
- Auth: signed out → 401 on all 4 endpoints. Non-member, `pending` and `removed` Members, and unknown trips → 404.
- Privacy: other Members' GET never includes my records, including the trip owner's. Owner, editor or viewer PATCH/DELETE on someone else's record → 404 `personal_expense_not_found`, and the record is unchanged. That 404 body is identical to the one for an unknown id. My own record from another trip, used via this trip's path → 404. A Personal Expense id under `/expenses/:id` → 404. `ownerId` in the body → 400.
- Viewer: creates, edits and deletes their own records; gets 404 on the owner's.
- 400 cases: bad or wrong-type category; bad method; amount 0, negative, 1.5, `"100"` or over ฿20,000,000; missing, blank or 201-char title; note over 2000 characters; date as `2026/12/13`, `2026-02-30` or missing; date one day before or after the trip (`date_outside_trip`, on both POST and PATCH); server-owned fields (`tripId`, `currency`, `baseAmount`, `id`, `createdAt`, `payerId`); malformed JSON; empty PATCH; invalid PATCH fields, with nothing changed afterwards. Boundaries that are accepted: amount 1 and ฿20,000,000, the first and last trip days, a 200-char title, and all 6 categories. Group Expense POST or PATCH with `shopping` → 400.
- Group money: snapshots of `/expenses`, `/balances` (total ฿30,350, Net, Outstanding, Suggested Transfers), `/settlements`, `/summary`, `/activity`, the Activity count and the trip itself are deep-equal before and after these steps: add (by owner, editor and viewer, including a ฿20M record), edit, and delete a seed record. Each Member's own `/balances` view is also unchanged.
- Cleanup:
  - A hard-deleted Member (N, viewer, no Expenses) loses their records. Other Members' records stay, and so do N's records in another trip.
  - A soft-removed Member (Mint, who is referenced by Expenses and has Outstanding 0) keeps their records in the DB, but gets 404 on GET and POST.
  - Deleting a trip removes all of its records and leaves other trips' records alone.

**Bugs:** none found.

**Spec questions (Personal Expenses):**
11. **Soft-removed Member's records:** the task says "removing a Member deletes their records". The backend and schema.md (open question 11) delete them only on a hard delete. On a soft remove, which happens whenever the Member appears in an Expense or Settlement, the records are kept but nobody can see them. This matches the documented proposal. API.md says "(hard delete)", so the documents agree, but it should be confirmed as the final decision.
12. **Empty note:** `note: ""` is accepted and stored as an empty string, and `note: null` on POST → 400. Only PATCH accepts `null`. Decide whether `""` should be treated as "no note".
13. **Title whitespace:** `title` is trimmed and inner whitespace is collapsed (same `label()` as Places). API.md doesn't mention this.

**No coverage:** a Claimed Unclaimed Member's records (an Unclaimed Member can't sign in, so it can't own records today); concurrent edits of the same record; live-stack curl (not run in this pass).

---

## Admin API (`/api/admin/*`) — QA pass, branch `feat/admin-dashboard`

Tests: `backend/src/qa/admin.qa.test.ts` (80 tests, 77 pass, 3 fail on purpose). Sources: API.md "Admin", SPEC "ผู้ดูแลระบบ (Admin)", ADR 0002, schema.md. Full backend suite: 788 tests, 785 pass, 3 fail (all ADMIN-BUG tests in this file). `eslint` and `tsc --noEmit` are clean.

**Checked and passing:** 401 signed out / 404 `not_found` for non-admin on every route including POST, DELETE, PATCH and unknown sub-paths; unset, empty, whitespace and comma-only `ADMIN_USER_IDS` admit nobody (via `loadConfig`); Personal Expenses and Personal checklist items change none of `spent`, overview, counts, activity (deep-equal snapshots of 12 admin responses); no `providerSubject`, `token`, `fileKey`, documents or shares in any response; paging (past the end, `page=0/abc/-1/1.5`, repeated params → 400), sort/dir, provider/status filters, regex metacharacters in `q`, owner search by Member displayName and User name, owners = active owner Members only (several owners, unclaimed owner, removed/pending excluded); trip status around the Asia/Bangkok boundary (fake clock at 16:59 and 17:30 UTC); force sign-out (204, version +1, old signed cookie then 401, re-login works, self 409, unknown/non-admin 404, other admin allowed, concurrent calls); request log skips `/api/health` and `/api/admin/*`, never stores a query string, cap 1000, failed or throwing write does not fail the request; `lastSeenAt` set once, not rewritten within 10 min, rewritten after 11, not set by a 401; `/system` 24 buckets, counts, slow = `ms >= 500`, filters, paging, p95, Mongo-down → 200.

### ADMIN-BUG-1: request log records `/API/ADMIN/*`, `/API/HEALTH` and `/api/health/` (FIXED)
- Severity: low
- Endpoint: any `GET /API/ADMIN/users` (admin), `GET /API/HEALTH`, `GET /api/health/`
- Expected: API.md "skipping `/api/health` and `/api/admin/*`". Express matches routes case-insensitively and ignores a trailing slash, so these are the same routes.
- Actual: `shouldRecordRequest` compares the raw path with `===` / `startsWith`, so these requests are stored in `requestLogs` (admin reads fill the log with themselves, and health probes with a trailing slash add noise).
- Repro: createApp with `recordRequests: true`; `GET /API/ADMIN/users` as admin; `requestLogs` has an entry with that path.
- Test: backend/src/qa/admin.qa.test.ts:610
- Fix hint: lower-case the path and strip a trailing slash before comparing (`src/utils/request-log.ts`).

### ADMIN-BUG-2: requests with a path over 500 characters are silently not logged (FIXED)
- Severity: low
- Endpoint: any, e.g. `GET /api/aaaa…(600)`
- Expected: "`requestLogs` keeps the latest 1,000 requests". Every request should have an entry (probing with long URLs is exactly what an admin wants to see).
- Actual: the `requestLogs` validator has `path` maxLength 500, the insert fails, and `.catch(() => undefined)` hides it. No entry, no error.
- Test: backend/src/qa/admin.qa.test.ts:687
- Fix hint: truncate `path` to 500 before insert.

### ADMIN-BUG-3: `rateLimit.blocked24h` misses 429s in the oldest partial hour (FIXED)
- Severity: low
- Endpoint: `GET /api/admin/system` as admin
- Expected: "`blocked24h` counts 429s" in the last 24 hours (API.md; task: blocked24h counts 429s).
- Actual: `requestLogsSince(hours[0], …)` starts at the start of the oldest hourly bucket (`floor(now − 23h)`), but `blocked24h` filters on `now − 24h`. A 429 from 23.5 h ago at 10:10 is before 11:00 the previous day, so it is not counted. Up to 1 hour of the window is lost (the 24 h window is really 23–24 h).
- Repro: fake `Date` to 10:10; insert a 429 log dated now − 23.5 h; `blocked24h` is 0, expected 1.
- Test: backend/src/qa/admin.qa.test.ts:828
- Fix hint: query from `min(hours[0], now − 24h)`.

### Spec questions (Admin)
1. **Trip detail `members`:** `listTripMembers` returns active and pending Members and hides removed ones. API.md only says `members: {…status}[]`. The `status` field suggests all statuses may be wanted; confirm that removed Members should be hidden from the admin view.
2. **Out-of-window logs:** the 1,000-request cap means `errorsByHour` and `blocked24h` undercount on a busy day (older rows are overwritten). Fine for an MVP, but the UI should not present them as exact.
3. **Test environment:** `createApp` skips request logging unless `recordRequests: true` or `NODE_ENV != test`. Documented in code, not in API.md or schema.md.

**Not covered:** live :4000 stack beyond one 401 curl (admin ids there are unknown to this pass; per instructions the server was not touched); load/race on the real 1,000-row cap while writing; real-time rate-limiter 429s (the test is best-effort and returns early if the limiter does not trip).

---

## Expense Photos and group Expense `note` (B31a, B31b, B47a, B47b; photos on A11, A12, B29, B30, B44-B46)

Scope: backend working tree on 2026-11-30 (uncommitted). Tests: `backend/src/qa/expense-photos.qa.test.ts` (27), `personal-expense-photos.qa.test.ts` (18), `personal-expense-photos.cleanup.qa.test.ts` (5), `expense-photos.race.qa.test.ts` (1). 51 tests: 50 pass, 1 fails (BUG-1). The upload limiter is 30 per User per test file, so the suites are split across files.

Covered and passing: 401 / 404 for non-Member, pending and removed Members; editor-who-did-not-create-it and viewer 403 (group); owner on any Expense; Personal Expense photos are 404 `personal_expense_not_found` for every other Member and identical to an unknown id; file type read from the bytes (JPEG named .pdf accepted, PDF named .jpg, GIF, SVG, empty rejected; PNG / WebP / HEIC accepted); missing file / wrong field / two files 400; exactly MAX_UPLOAD_BYTES accepted, +1 byte 413; cap of 10 incl. 3 concurrent uploads at 9 (both kinds); photos oldest first, `[]` and absent-field documents read as `[]`; PATCH keeps photos (title, amount + shares, method, `slipDocId: null`), `photos` in a POST / PATCH body cannot plant or clear photos; `note` round-trips, `note: null` removes the key, 2000 chars OK, 2001 chars 400; Slip untouched; signed URLs (missing / tampered / future-dated exp / swapped photo / swapped kind / Place and Document signatures all 403, expired 403, deleted photo or Expense 404); no Activity, balances and summary unchanged; files removed on photo delete, Expense delete, Personal Expense delete, hard Member removal (B6) and Trip delete (B3).

### BUG-1: upload racing with DELETE of the Expense leaves an orphan photo file — FIXED
- **Fixed (backend):** `deleteExpense` uses `findOneAndDelete` and `expense.service.remove` removes the files of the document actually deleted (as `deletePersonalExpense` does). `expense-photos.race.qa.test.ts` passed 10 of 10 runs. Also fixed: PATCH of a group Expense now uses `$set` / `$unset` and never writes `photos`, so it cannot drop or resurrect a photo changed concurrently (`routes/expense-patch-note.test.ts`).
- Severity: low (storage leak, the file is unreachable: no URL can be signed for it)
- Endpoint: `POST /api/trips/:tripId/expenses/:expenseId/photos` as owner or creator, at the same time as `DELETE /api/trips/:tripId/expenses/:expenseId`
- Expected: API.md B31 / "Expense photos": deleting an Expense deletes its photo files.
- Actual: both calls can answer success (`201` upload, `204` delete). `expense.service.remove` deletes the document and removes the file keys it read before the upload's `$push`, so the new file stays on disk with no document. The same shape exists for Personal Expenses (B47) and was not tested separately.
- Test: `backend/src/qa/expense-photos.race.qa.test.ts` ("when both succeed, the uploaded photo's file is not left orphaned on disk"). Timing dependent (the interleaving happens in roughly 1 of 10 tries; the test loops 24 times), failed 2 of 3 runs here. Passes vacuously if the interleaving never occurs.

### Spec questions (Expense Photos)
1. **RESOLVED (blank = absent for both kinds, whitespace-only included, on create and PATCH; stated in API.md).** `note: ""` on PATCH: group Expense (B30) treats it as "remove the note" (key absent), Personal Expense (B46) stores and returns `note: ""`. API.md only defines `null`. Decide one rule (suggest: blank = absent for both, like `cardName`). Whitespace-only notes (`"   "`) are stored untrimmed on both.
2. A soft-removed Member (still named by an Expense or Settlement, B6) keeps their Personal Expenses and photo files; API.md says only "hard delete" removes them. The Member cannot read them, but the files stay until the Trip is deleted. Intended?
3. A signed photo URL stays valid for ~15 minutes after the Member who got it is removed, and a Personal Expense photo URL is usable by anyone who holds it (by design for the local driver and S3 presigned links). Confirm this is accepted.

---

## Checklist Item Due Date (B35, B36; `docs/checklist-due-date.md` phase 3)

Scope: backend working tree on branch `feat/checklist-due-date`, 2026-12-03 (uncommitted). Tests: `backend/src/qa/checklist.p45.qa.test.ts`, new `describe("Due Date")` block (55 tests; the file now has 86). All pass. No bugs found.

| Task | Result | Covered by |
| --- | --- | --- |
| 3.1 set / clear on a group item per role | pass | owner and editor 200 (set, clear, POST with date); viewer 403 for set, `null` and POST, date unchanged; not in trip 404; pending Member 404; signed out 401 |
| 3.2 personal items | pass | the item's owner sets/clears as owner, editor and viewer; viewer can POST with a date; other Members incl. the trip owner get 404 on set and clear, date unchanged; not in anyone else's list |
| 3.3 invalid dates | pass | `2026-02-30`, `2026-13-01`, `5/12/2026`, date + time (with and without Z), `""`, number, boolean → 400 on PATCH and POST, item unchanged; `null` on POST (group and personal) → 400 |
| 3.4 accepted dates | pass | past date, date after the trip, `2028-02-29` on POST and PATCH; `2027-02-29` → 400 |
| 3.5 clearing | pass | key absent in the PATCH response, GET and the stored document (group and personal); clearing again and clearing an item that never had a date → 200; no `null` anywhere in the list; omitted `dueDate` in PATCH leaves it |
| 3.6 other changes keep the date | pass | tick, untick, assignee change / clear (editor and viewer), personal tick, text + category edit |
| 3.7 viewer `{ done: true, dueDate }` | pass | 403 (also with `dueDate: null`), `done` / `doneBy` / `dueDate` unchanged, no Activity; viewer `{ done }` alone still 200 |
| 3.8 PATCH trip dates | pass | group and personal `dueDate` unchanged |
| 3.9 Activity | pass | group set / change / clear and POST with date: one entry each, text `แก้ไขรายการเช็คลิสต์ "…"`; editor `{ done, dueDate }`: one entry with the done text; personal create / set / change / clear: none and nothing in the feed; rejected requests (400 / 403 / 404): none |
| 3.10 regression | pass | full `npm test`: 43 files, 934 tests, all pass (includes `routes/phase5.test.ts` and the earlier checklist QA tests) |

Also checked: extra field next to `dueDate` → 400.

**Not covered:** the live :4000 stack (not touched); the `$jsonSchema` validator on a bad `dueDate` is covered by `db/schema.test.ts`, not here; Template items and suggestions having no Due Date (existing default-item test only checks counts); overdue computation is frontend only.

---

## Group Fund (A18, B48–B54, B29/B30 `fromGroupFund`, B6; `docs/group-fund.md` phase 3)

Scope: backend working tree on branch `feat/group-fund`, 2026-12-04 (uncommitted). Tests: `backend/src/qa/group-fund.qa.test.ts` (105 tests, own trip `qa-gf` in a throwaway memory database; figures worked out by hand from the "Test numbers" table). Live :4000 stack: read-only smoke only (health, Tokyo A18 `null`, outsider 404); nothing written there.

Result: **104 pass, 1 fails on purpose** (GF-BUG-1). `npm run lint` and `npx tsc --noEmit` clean. Full `npm test`: 46 files, 1096 tests, 1095 pass, 1 fail (GF-BUG-1).

| Task | Result | Covered by |
| --- | --- | --- |
| 3.1 permission matrix | pass | A18 for owner / editor / viewer (null, then the view), outsider 404, pending and removed Member 404, signed out 401. B48: owner and editor 201, viewer 403. B49–B54: editor who is not the Holder (even the creator) 403, other viewer 403, state unchanged afterwards; owner who is not the Holder, Holder editor and Holder viewer run the whole life cycle; no Group Fund yet → 404 `group_fund_not_found` |
| 3.2 Test numbers | pass | Leftover (balance ฿2,000, position +฿500, A −฿1,500, B/C/D +฿500) and Short (−฿1,200, −฿300, A +฿900, B/C/D −฿300), open (Outstanding 0) and closed; view shape (`id`, no `targetPerMember` / `closedAt` / `closedBy` keys when absent, `null` target removes the key) |
| 3.3 sum 0, A2 = A14 = summary | pass | `outstanding()` helper asserts all three agree and sum to 0 after each of ~12 steps (create, 4 contributions, Fund Expense, ฿400 Expense by B, close, edit, report, confirm, delete); figures match docs 5.3 / 5.4 |
| 3.4 split modes | pass | equal with remainder (฿100.01 / 4), equal among 3, `amount` mode, `shares` weights 1:2:3 with remainder, `amount` mismatch → 400, a sharer who never contributed |
| 3.5 payerId ignored, move on / off | pass | Holder stored on create and PATCH; missing `payerId` still 400; normal → fund → normal updates `spent`, `balance` and Outstanding each time; `payer_required`; missing key keeps state; `false` on a normal Expense is a no-op and never stored; editor rights unchanged |
| 3.6 closed Group Fund | pass | new Fund Expense, moving one on, add / delete contribution → 409 `group_fund_closed`, nothing changes; existing Fund Expense edited (฿10,000 → ฿13,200 flips Leftover to Short) and deleted, balances recompute; keeping an Expense on a closed fund and taking it off both work; double close, reopen when open |
| 3.7 overspending | pass | accepted, balance −฿3,000, effects hand-checked, close keeps Outstanding at 0 |
| 3.8 validation | pass | amount 0 / negative / decimal / string / null / over ฿20,000,000 (exactly ฿20,000,000 accepted); other trip's Member, pending, removed and unknown Member → `unknown_member` on B48, B49 and B51; unknown keys; `targetPerMember` null / 0 / negative / decimal / string on B48; `group_fund_in_use`, `contribution_limit` (501st), `contribution_not_found`, `group_fund_exists`; Thai message and shape on every error; failed writes add no Activity |
| 3.9 races | pass | 3 creates → [201, 409, 409] × 5 rounds; 3 closes → [200, 409, 409] × 5; contribution + close × 15 rounds: every 201 is in the fund, every 409 is not (both outcomes seen is not required); 4 parallel contributions all kept; double delete of one contribution → [200, 404] |
| 3.10 reopen | pass | works with no new Settlement; refused with `settled_after_close` after a sent and after a confirmed one (`canReopen` false); a Settlement made before closing does not block; closing again gives a new `closedAt`; removed Holder `group_fund_holder_removed`, pending Holder fine |
| 3.11 settle after closing | pass | Leftover (3 × ฿500 from A), Short (3 × ฿300 to A, viewer Ploy reports as payer) and closed + normal Expense: report and confirm every Suggested Transfer, sum 0 and agreement at each step, everyone ends at 0, no transfers left |
| 3.12 removing a Member | pass | Holder → `group_fund_holder`; position ≠ 0 (contributed, or Share only) → `group_fund_not_settled`; position 0 with a past contribution → soft-removed, Σ rows still equal `contributed` / `spent`; contribution of a removed Member → `member_removed`; never involved → hard-deleted; after closing a non-zero Outstanding → `outstanding_not_zero`, settled Holder removable |
| 3.13 Claim, delete trip | pass | Claim keeps the contribution and row; an Unclaimed Holder who is Claimed can manage the fund; close after Claim sums to 0; B9 preview counts a Fund Expense only for a sharer, at their Share; DELETE trip leaves no `groupFunds` document and another trip's stays; a new fund can be created after delete |
| 3.14 privacy | pass | another trip's contribution id → 404 and untouched; a User only in Tokyo gets 404 on every route of this trip; Tokyo seed balances unchanged by this trip's fund; `fromGroupFund: true` in a trip with none → 400 even if another trip has one; another trip's Expense id on PATCH → 404 |
| 3.15 contributions are not spending | pass | trip total, `byCategory`, admin `spent` unchanged by add / delete contribution, close, reopen; a Fund Expense counts like any Expense; A2 row unchanged by a contribution |
| 3.16 regression | pass | full suite 1095 / 1096; the only failure is GF-BUG-1 below. Also Activity: create, contribution added / deleted, close, reopen, delete add one Activity each (type `settlement`, `refId` null), contribution text names Member and amount, a Fund Expense keeps type `expense` with `จากกองกลาง` |

### GF-BUG-1: `seed()` does not wipe `groupFunds`, so `npm run seed` / a reseed leaves old Group Funds on the fresh seed trips — FIXED
- Severity: low (dev and test tooling only; no production path), but it silently changes the seed trips' Outstanding once a leftover Group Fund is closed
- Endpoint: none; `backend/src/seed/seed.ts` "Wipes every seeded collection". `groupFunds` is not in `createSeed()`, so it is never emptied
- Steps: `POST /api/trips/tokyo-winter/group-fund {holderId}` + a contribution, then run the seed (or `useTestDb().reseed()`), then read the table
- Expected: `docs/group-fund.md` "The seed data does not change. Many tests depend on its figures" and the seed's own doc comment: after a reseed the database is the 4 seed trips and nothing else
- Actual: the Group Fund is still there; `GET /api/trips/tokyo-winter/group-fund` returns it
- Test: `backend/src/qa/group-fund.qa.test.ts`, "reseeding the database leaves no Group Fund behind" (fails). The other tests in the file clear `groupFunds` themselves in `beforeEach` for this reason
- Fix hint (for `backend`): also `deleteMany({})` on `groupFunds` in `seed()` (an empty seed collection)
- Fixed: `seed()` now also runs `deleteMany({})` on `groupFunds`. Same gap: `requestLogs` is not in the seed data either (log rows only, no effect on balances; not changed)

### Review of the "(backend)" notes under "Left to fix together"
1. `rows` lists a removed or pending Member with a non-zero `contributed` or `share` even when `position` is 0. **Does not break a rule.** "a figure other than 0" is ambiguous, but listing them keeps Σ `rows[].contributed` = `contributed` and Σ `share` = `spent` (tested), which is what a UI needs. Suggest the docs say "any of contributed, share, position or settlementEffect". Never-involved removed Members are absent, as the rule says.
2. B49 with `{}` returns the current view. **Does not break a rule.** Every field of B49 is optional, so an empty change is a valid no-op; it adds no Activity and changes nothing (tested).
3. B51 checks `unknown_member` before `group_fund_closed`. **Does not break a rule.** API.md B51 lists the errors in that order and says "chosen in the order listed" (tested: unknown Member on a closed fund → 400).
4. B9 join preview no longer counts a Fund Expense as paid by an Unclaimed Holder. **Does not break a rule.** A Fund Expense has no payer (CONTEXT.md Expense); the preview now counts it only for a sharer, at their Share (tested).

### Spec questions (Group Fund)
1. `rows` rule: say which of the four figures counts for "a figure other than 0" (see note 1 above).
2. A18 for a pending or removed Member answers 404 like every trip route, so a removed Holder cannot read the fund. Fine, but the Holder-removed case (`group_fund_holder_removed`) is then reachable only by an owner; worth one line in the docs.
3. A viewer who is the Holder can contribute / close but cannot create an Expense, so the Holder cannot spend the fund personally. This follows "Paying from the Group Fund: any owner or editor"; stated here so the frontend does not offer it.
4. B50 deletes a closed Group Fund that has no contributions and no Fund Expenses. Allowed by the rules; not tested as a user flow.

**Not covered:** an Expense saved at the same moment as closing, and a Settlement reported at the same moment as reopening (docs/db/schema.md 5 names both as races that remain without a transaction); manager check before body validation order (not defined); viewer-filtered `GET /balances` combined with a closed fund (rows are filtered to the viewer's own, covered by the older money tests only); the live :4000 stack beyond the read-only smoke.

### Flaky test in the Admin suite (`admin.qa.test.ts`, request log order) — FIXED in the test
- Symptom: one full run failed at about line 633 (`never stores the query string`, `expect(rows.map(r => r.path)).toEqual([...])`), later runs passed.
- Cause: timing-dependent test, **not related to the Group Fund**. `requestLogWriter` stores each log fire-and-forget on `finish`; the test read the logs with `sort({ $natural: 1 })` (insertion order) and asserted request order. When two inserts reach MongoDB over different pool connections the stored order can differ from the request order. Reproduced by running the `requestLogs recording` block 6 times in parallel: 5 of 6 runs failed (`records method, path, status…` saw the 401 row first; `every request counts…` also failed once). No Group Fund code runs in these requests.
- Fix (test only): `logs()` now sorts by `at` (time the request finished) instead of `$natural`. After the change, 16 of 16 parallel runs passed. The server code is correct as is (the admin dashboard orders by `at`).

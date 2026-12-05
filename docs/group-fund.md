# Group Fund (กองกลาง) — task list

Members put money into a shared Group Fund before or during the Trip, Expenses can be paid from it, and closing it folds what is left (or missing) into "ใครต้องโอนให้ใคร". The app only keeps the record; it never holds real money.

Read first: `CONTEXT.md` (Money), `docs/api/API.md` (A2, A14, B6, B29–B34), `docs/db/schema.md` (2.9, 2.10, 5.4, 5.5, 6)

**Order:** 1 Schema → 2 Backend → 3 API QA → 4 Frontend → 5 App QA.
Phases 3 and 4 can run at the same time once phase 2 is done.

Text in Thai below is the exact UI copy. Do not translate it in the app.

**Rules for every agent:** use a fresh agent per phase. Keep the dev servers on `:3000` and `:4000` running. Do not commit. Tick a task only when it is done. Put small issues in "Left to fix together" at the end instead of stopping.

---

## Decisions (apply to every phase)

Chosen by the user:

- **Contributions** are recorded in one step by the Fund Holder or a trip owner. There is no report / confirm flow.
- **Leftover money** stays out of Outstanding while the Group Fund is open, and counts once it is closed.
- **Overspending** is allowed with a warning. A negative balance means the Holder advanced the difference.
- **Paying from the Group Fund:** any owner or editor, with the same rights as a normal Expense.

Defaults:

- One Group Fund per Trip. The Holder is any active Member, including an Unclaimed one or a viewer.
- An owner or editor creates it. After that only the Holder or an owner can change it, record or delete contributions, close, reopen or delete it. Below, "manager" means Holder or owner.
- The target per person is optional and only shows who still has to pay. It is never a debt.
- Contributions can be added and deleted, not edited, and only while the Group Fund is open.
- The Holder can change, and the Group Fund can be deleted, only while it has no contributions and no Fund Expenses.
- Reopening is refused if any Settlement was created after the Group Fund closed, because refunds already sent would be counted wrongly.
- Every role sees the whole Group Fund (they can already see all Expenses and Settlements).
- After closing, existing Fund Expenses can still be edited or deleted and balances recompute. No Expense can be newly put on a closed Group Fund.
- Contributions are not spending: they never count in the trip total, categories or the budget.
- The seed data does not change. Many tests depend on its figures.
- **Out of scope:** slips on contributions, partial withdrawals, changing the Holder mid-trip, several Group Funds, forfeiting a drop-out's deposit to the group, reminders, real PromptPay QR.

### Money rules

Integer satang only. Everything is computed on each request, never stored.

| Term | Rule |
| --- | --- |
| Fund Expense | Each sharer counts as having paid their own Share: `paid += share`, `share += share`. Net Balance does not change. Nobody is credited with the whole amount |
| Group Fund balance | Σ contributions − Σ Fund Expenses (may be negative) |
| Position of a Member | their contributions − their Shares in Fund Expenses |
| Settlement effect of a Member | their position; for the Holder, position − Group Fund balance |
| Group Fund open | no effect on Outstanding |
| Group Fund closed | Outstanding of each Member += their settlement effect |

Settlement effects always sum to 0, so Outstanding does too.

**Test numbers** — A, B, C, D put in ฿3,000 each, A is the Holder, equal split:

| Case | Spent | Balance | Each position | Effect on A | Effect on B, C, D |
| --- | --- | --- | --- | --- | --- |
| Leftover | ฿10,000 | ฿2,000 | +฿500 | −฿1,500 | +฿500 each |
| Short | ฿13,200 | −฿1,200 | −฿300 | +฿900 | −฿300 each |

### Data shape

```ts
GroupFund {
  _id, tripId, holderId,
  targetPerMember?: Satang,            // absent = no target, never null
  status: "open" | "closed",
  contributions: [{ _id, memberId, amount, note?, recordedBy, createdAt }],  // max 500
  createdBy, createdAt, closedAt?, closedBy?   // closed* only while closed
}
Expense += fromGroupFund?: true            // absent = paid by a Member; payerId is stored as the Holder
```

### API

Mounted at `/api/trips/:tripId/group-fund`.

| # | Method & path | Who | Body → Response |
| --- | --- | --- | --- |
| A18 | `GET /` | any | → `GroupFundView \| null` |
| B48 | `POST /` | owner, editor | `{ holderId, targetPerMember? }` → `201 GroupFundView`. `holderId` is not an active Member → `400 unknown_member`; already one → `409 group_fund_exists` |
| B49 | `PATCH /` | manager | `{ holderId?, targetPerMember?: n \| null }` → `GroupFundView`. New `holderId` is not an active Member → `400 unknown_member`; Holder change while in use → `409 group_fund_in_use` |
| B50 | `DELETE /` | manager | → `204`. In use → `409 group_fund_in_use` |
| B51 | `POST /contributions` | manager | `{ memberId, amount, note? }` → `201 GroupFundView`. `note` max 200, blank = absent. Not an active Member → `400 unknown_member`; closed → `409 group_fund_closed`; 500 already → `409 contribution_limit` |
| B52 | `DELETE /contributions/:contributionId` | manager | → `GroupFundView`. Closed → `409 group_fund_closed`; `404 contribution_not_found`; its Member has been removed → `409 member_removed` |
| B53 | `POST /close` | manager | → `GroupFundView`. Already closed → `409 group_fund_closed` |
| B54 | `POST /reopen` | manager | → `GroupFundView`. Not closed → `409 group_fund_open`; the Holder has been removed → `409 group_fund_holder_removed` (a pending Holder is fine); a Settlement created at or after `closedAt` → `409 settled_after_close`. `canReopen` follows the same rules |

No Group Fund yet → `404 group_fund_not_found` on B49–B54. Not allowed → `403 forbidden`.

`GroupFundView` = the Group Fund (with `id` instead of `_id`) plus `{ contributed, spent, balance, canReopen, rows: [{ memberId, contributed, share, position, settlementEffect }] }`. `rows` has every active Member, plus anyone else with a non-zero `contributed`, `share`, `position` or `settlementEffect`.

**B29 / B30** also accept `fromGroupFund?: boolean`:
- `true` needs an open Group Fund, or an Expense already on it. Otherwise `409 group_fund_closed`, or `400 group_fund_not_found` when there is none.
- When on the Group Fund, the server stores the Holder as `payerId` and ignores the one sent. B29 still requires `payerId`.
- `false` on PATCH removes the key; for an Expense on the Group Fund the real `payerId` must be in the same request, else `400 payer_required`. A missing key keeps the current state.

**B6** (remove a Member) while the Group Fund is open: the Holder → `409 group_fund_holder`; position ≠ 0 → `409 group_fund_not_settled`.

---

## Phase 1 — Schema (agent: `mongo-schema-designer`)

Edit `docs/db/schema.md` and `CONTEXT.md` only. No code changes.

- [x] 1.1 `CONTEXT.md`: add **Group Fund** (กองกลาง), **Fund Holder** (คนถือกอง) and **Contribution** (เงินลงกอง), each with its _Avoid_ words
- [x] 1.2 `CONTEXT.md`: amend **Expense** (paid by one Member or from the Group Fund), **Net Balance** (a Share of a Fund Expense counts as paid by that Member) and **Outstanding** (includes a closed Group Fund, not an open one)
- [x] 1.3 New section for `groupFunds`: shape, why it is its own collection, and why contributions are embedded (one `$push` filtered on `status: "open"` cannot race with closing)
- [x] 1.4 `$jsonSchema` for `groupFunds`: `additionalProperties: false`, positive integer money, max 500 contributions, and `closedAt` / `closedBy` required when closed and not allowed when open
- [x] 1.5 Unique index on `tripId` (one Group Fund per Trip; closes the race between two creates). Confirm nothing else is needed
- [x] 1.6 `expenses`: add optional `fromGroupFund`, only `true`, not in `required`. Confirm no new index is needed
- [x] 1.7 Section 5: the conditional updates for B49–B54, Delete Member (B6) including references from `holderId` and `contributions.memberId`, and Delete Trip (B3). State which races remain without a transaction: an Expense saved while closing, a Settlement reported while reopening
- [x] 1.8 Section 6: the balance computation with the Group Fund. Say clearly that the projection of `expenses` must include `fromGroupFund`
- [x] 1.9 State that no migration is needed: `ensureSchema` creates the collection and runs `collMod` on start
- [x] 1.10 Add `groupFunds` and `Expense.fromGroupFund` to the table of differences from SPEC (2.17 updates SPEC)

**Done when:** the backend can use the shape, validator, index and write paths without making further decisions.

## Phase 2 — Backend (agent: `backend`)

### Money rules first
- [x] 2.1 `src/domain/money/`: a pure `group-fund.ts` with the Group Fund balance, positions and settlement effects
- [x] 2.2 `balance.ts`, `trip.ts`: Fund Expenses in `netBalances`; a closed Group Fund in `outstandingBalances`. Make the `groupFund` argument (`… | null`) **required** in `outstandingBalances`, `tripBalances` and `outstandingOf`, so the compiler finds every caller
- [x] 2.3 Unit tests: both cases in "Test numbers", open vs closed, an uneven split, a sharer who never contributed, a satang remainder, and a sum of 0 in each. Existing expectations pass unchanged with `groupFund = null`

### Storage and reads
- [x] 2.4 `schemas/models.ts`, `db/validators.ts`, `db/collections.ts`: `groupFunds` and `Expense.fromGroupFund`, as designed in phase 1
- [x] 2.5 `models/balance.model.ts` `loadBalanceInputs`: load the Group Fund, and **add `fromGroupFund` to the expenses projection**. If it is missing, the Holder is silently credited with the full amount in A2 and B6
- [x] 2.6 `services/balance.service.ts`, `views/balance.view.ts`: use the Group Fund in A14 and summary. In summary, `items[].paid` of a Fund Expense is the Member's own Share

### Endpoints
- [x] 2.7 Group Fund schema, model, service, controller, view and routes, following the settlement files; mount in `app.ts` behind `requireUser, requireMember`
- [x] 2.8 A18 and B48–B50
- [x] 2.9 B51–B54, each as one conditional update on the current status
- [x] 2.10 Manager check in the service: the Holder in any role, or an owner. An editor who created the Group Fund but is not the Holder gets `403`

### Changes to existing code
- [x] 2.11 `schemas/money.ts`, `services/expense.service.ts`: `fromGroupFund` in B29 and B30. The Expense view returns it
- [x] 2.12 `services/member.service.ts` `remove`: the two new `409`s. `isMemberReferenced` also checks the Holder and contributions, so a past contributor is soft-removed
- [x] 2.13 `models/trip.model.ts` `deleteTripCascade`: delete `groupFunds`
- [x] 2.14 Activity with type `settlement` and `refId: null` for create, contribution added / deleted, close, reopen, delete, e.g. `รับเงินเข้ากองกลางจาก Mint ฿3,000`. Fund Expenses keep type `expense`, with `จากกองกลาง` in the text
- [x] 2.15 Route tests `src/routes/group-fund.test.ts`: every endpoint and error code, B29 / B30 with `fromGroupFund`, B6, B3, and that A2, A14 and summary agree before and after closing. Extend `src/db/schema.test.ts`

### Docs
- [x] 2.16 `docs/api/API.md`: A18, B48–B54, and the changes to A14, B6, B29 and B30
- [x] 2.17 `docs/design/SPEC.md`: the `GroupFund` model, `Expense.fromGroupFund` and a short section with the money rules

**Done when:** `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build` pass in `backend/`, and the dev server on `:4000` is still running.

## Phase 3 — API QA (agent: `qa-api`)

Add tests in `backend/src/qa/group-fund.qa.test.ts` and results to `docs/qa/api-report.md`. Do not fix backend code.

- [x] 3.1 Permission matrix for A18 and B48–B54: owner / editor who is not the Holder / Holder who is an editor / Holder who is a viewer / other viewer / not in the trip / signed out
- [x] 3.2 Both cases in "Test numbers" through the API, before and after closing
- [x] 3.3 After every step, Outstanding sums to 0, and A2, A14 and summary give the same figure per Member
- [x] 3.4 Fund Expense in `equal`, `amount` and `shares` modes, including a satang remainder
- [x] 3.5 `payerId` sent with `fromGroupFund: true` is ignored; moving an Expense onto and off the Group Fund updates both the Group Fund and the balances
- [x] 3.6 Closed Group Fund: adding or moving an Expense onto it, and adding or deleting a contribution → `409`. Editing or deleting an existing Fund Expense works and recomputes
- [x] 3.7 Overspending is accepted and the balance is negative
- [x] 3.8 Must return `400`: amount `0`, negative, decimal, a string; a Member of another trip; a pending or removed Member; unknown keys; `targetPerMember: null` in B48
- [x] 3.9 Races: two creates → one `409`; a contribution sent together with close is either counted or refused, never lost; two closes → one `409`
- [x] 3.10 Reopen works before any new Settlement and is refused after one, whether it is sent or confirmed
- [x] 3.11 Settling after closing: report (B32) and confirm (B33) the Suggested Transfers until everyone is at 0
- [x] 3.12 Removing a Member: the Holder, position ≠ 0, position 0 with a past contribution (soft-removed), never involved (deleted)
- [x] 3.13 Claiming an Unclaimed Member keeps their contributions; deleting the trip leaves no `groupFunds` document
- [x] 3.14 Privacy: another trip's Group Fund or contribution id cannot be read or changed
- [x] 3.15 Contributions never change the trip total, categories or the admin "spent" figure
- [x] 3.16 Regression: all existing expense, settlement, member and money tests pass

**Done when:** every task has a pass / fail result, and bugs sent back to `backend` are fixed and re-tested.

## Phase 4 — Frontend (agent: `frontend`)

There is no mockup. Reuse existing components and tokens.

### Data and logic
- [x] 4.1 `src/lib/api/types.ts`: `GroupFund`, `GroupFundRow`, `GroupFundContribution`, `Expense.fromGroupFund`. `queries.ts`: `getGroupFund`. New `group-fund-actions.ts` for B48–B54
- [x] 4.2 `src/lib/money/balance.ts`: the same rules as the backend, with the `groupFund` argument required. Same test numbers as 2.3
- [x] 4.3 `src/lib/permissions.ts`: `canCreateGroupFund`, `canManageGroupFund`
- [x] 4.4 New pure `src/lib/group-fund.ts` with tests: what each Member still lacks, the overspending warning (when editing, add the Expense's old amount back first), and the closing preview lines
- [x] 4.5 `expense-draft.ts`, `expense-write.ts`, `form-initial.ts`: carry `fromGroupFund`. Always send it on PATCH, so switching back to a Member works

### Group Fund page `trips/[tripId]/group-fund`
- [x] 4.6 No Group Fund: one line of explanation, `ใครถือเงิน`, `เก็บคนละ (ไม่บังคับ)`, button `ตั้งกองกลาง`. People who cannot create see `ยังไม่มีกองกลาง`
- [x] 4.7 Open: `เหลือในกอง ฿2,000`, with collected and spent under it, and the Holder's name. A negative balance reads `กองติดลบ ฿300 · {ชื่อ} ออกให้ก่อน`
- [x] 4.8 One row per Member: `ลงแล้ว ฿2,000 · ยังขาด ฿1,000`, or `ครบแล้ว`. Without a target, only `ลงแล้ว ฿2,000`
- [x] 4.9 `รับเงินเข้ากอง` opens a `BottomSheet`: Member, amount (prefilled with what they lack) and an optional note. Errors show inside the sheet and it stays open
- [x] 4.10 Contribution history with delete (`ConfirmDialog`), and the list of Expenses paid from the Group Fund
- [x] 4.11 `ปิดกอง`: the `ConfirmDialog` previews each person's result, e.g. `Mint ได้คืน ฿500`, `Act ต้องคืน ฿1,500`, then goes to Summary
- [x] 4.12 Closed: shows the final result, a link to Summary, and `เปิดกองอีกครั้ง` when `canReopen`
- [x] 4.13 Change the target; change the Holder or delete the Group Fund only while it is unused
- [x] 4.14 Trip ended and the Group Fund still open: managers see `จบทริปแล้ว ปิดกองเพื่อคืนเงินที่เหลือ`

### Existing screens
- [x] 4.15 Expenses tab: a card `กองกลาง · เหลือ ฿2,000` linking to the page. If there is none, owners and editors in a trip with 2 or more Members see a small `ตั้งกองกลาง` row
- [x] 4.16 `ExpenseForm.tsx`: a `กองกลาง` tile first under `จ่ายโดย`, shown while the Group Fund is open or when editing a Fund Expense. New Expenses still start with me as the payer
- [x] 4.17 Overspending warning under the tiles: `เงินในกองเหลือ ฿500 ขาด ฿300 คนถือกองออกให้ก่อน`. Saving still works
- [x] 4.18 Expenses list and detail: `จ่ายจากกองกลาง · หาร 4 คน`. Never show `{Holder} จ่าย`, the payer mark or `จ่ายแทน` for a Fund Expense
- [x] 4.19 Summary: while open, `กองกลางยังเหลือ ฿2,000 ยังไม่รวมในยอดนี้`. Once closed, an expanded row in `BalanceList.tsx` has a line `จากกองกลาง +฿500`
- [x] 4.20 `trips/page.tsx`: pass the Group Fund to `outstandingBalances`. A past trip with an open Group Fund is never `เคลียร์ครบแล้ว`
- [x] 4.21 Members page: the two new `409` messages are shown when a removal is refused
- [x] 4.22 Accessibility: tap targets at least 44px, states readable from the text and not from colour alone, labels on every control

**Done when:** `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build` pass in `frontend/`, the screens have been checked at 390px wide, and the dev server on `:3000` is still running.

## Phase 5 — App QA (agent: `qa-senior`)

Test in the browser at mobile width and write results in `docs/qa/app-report.md`. Do not fix code. Use a new trip with 4 Members: A (owner and Holder), B, C, D.

- [x] 5.1 Set up a Group Fund at ฿3,000 each and record 3 people: the page shows who still lacks money. Record the fourth → ฿12,000
- [x] 5.2 Pay ฿10,000 from the Group Fund, split by 4: ฿2,000 left, trip total ฿10,000, nobody owes anything
- [x] 5.3 Add a ฿400 Expense paid by B, split by 4: Outstanding B +฿300, A, C and D −฿100 each
- [x] 5.4 Close: the preview matches the result. Outstanding A −฿1,600, B +฿800, C +฿400, D +฿400, the same on the Expenses tab, Summary and trip card
- [x] 5.5 Transfer and confirm until everyone is at 0. Reopening is no longer offered
- [x] 5.6 Second trip: overspend by ฿1,200, see the warning, save, close, and check that A gets ฿900 back
- [x] 5.7 Edit an Expense from a Member to the Group Fund and back: payer, Group Fund balance and Outstanding are right each time
- [x] 5.8 Roles: an editor who is not the Holder can pay from the Group Fund but not manage it; a viewer who is the Holder can manage it; another viewer only looks
- [x] 5.9 Two people at once: one closes while the other has the Expense form open on `กองกลาง`. The second gets a clear message and loses nothing typed
- [x] 5.10 An Unclaimed Member contributes, then someone Claims the name: the contribution is theirs
- [x] 5.11 A drop-out: removal is refused with a message that says what to do; it works after their contribution is deleted and their position is 0
- [x] 5.12 Activity shows Group Fund events and their links open a sensible page
- [x] 5.13 Layout at 390px and on iPad: long names, ฿1,000,000, 10 Members
- [x] 5.14 Regression: a trip without a Group Fund looks and calculates as before; hotel and Transit Expenses, Personal Expenses, partial transfers

**Done when:** no high-severity bugs remain open, and fixed bugs have passed a re-test.

---

## Left to fix together

_(agents add small issues here)_
- (frontend, phase 5) The dev User switcher is 557px wide with the current Users and widens every page on a phone (development only).
- (done 2026-12-04, APP-29) Editing or deleting an old Expense that would change a removed Member's figure is refused with `409 member_removed` (B30 / B31); title, note, photos and money changes that leave their figure alone stay allowed, and a change that brings their Outstanding to exactly 0 is allowed so bad trips can be repaired.
- (done 2026-12-04, APP-32) B6 refuses with `409 settlement_unconfirmed` while a `sent` Settlement to or from the Member exists; B33 confirm still works. APP-31 (sent transfers hidden from the screen) was fixed with it.
- (waiting for the user's decision, APP-33) A removed Member cannot rejoin by invite link: B10 answers `409 already_member` because `softRemoveMember` keeps the User linked.
- (waiting for the user's decision) There is no way to cancel a transfer reported by mistake (sender cancel or receiver "not received"); with APP-32 such a Member cannot be removed until someone confirms.
- (frontend, low) The `ปิดกอง` preview can be out of date: if someone records a contribution while it is open, closing goes ahead with figures other than those shown.
- (frontend, low, APP-36) A refusal shown in a fund dialog repeats as a toast when the User presses browser back within about 1 second.
- (frontend, low, APP-37) `/trips` makes 6 API calls per Trip (4 before this branch) and is sometimes slow or fails for a User with about 90 Trips. There is no `error.tsx`.

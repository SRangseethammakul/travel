---
name: verify-travel-planner
description: Drive the Travel Planner web app (Next.js frontend :3001 + Express backend :4000 + MongoDB) the way a user does, at phone width in Chrome (DevTools MCP), and capture proof that a change works. Use to verify a UI or API change end to end, reproduce a bug in the real app, or collect screenshots/page text/API JSON as evidence. Not for unit tests (vitest) or single-endpoint contract tests (qa-api agent).
---

# Verify Travel Planner

Travel Planner is a mobile-first Thai web app for group trips: plan days, list places, record expenses, split money, settle up. Users touch the **web UI**; the backend is reached only through the frontend's `/api/*` rewrite. Verification drives the **user's own running dev stack**:

| Piece | Where | Notes |
| --- | --- | --- |
| Frontend | `http://localhost:3001` (`next dev -p 3001` in `frontend/`) | :3000 belongs to another project (`beyond`). Never use or stop it. |
| Backend | `http://localhost:4000` (`tsx watch` in `backend/`) | Started by the user with env from their shell (NODE_ENV=development, MONGODB_URI, secrets). `backend/.env` alone is not enough, so don't try to start it yourself. |
| Database | MongoDB `travel-planner` on `127.0.0.1:27017` (docker container `travel-mongo`) | Shared dev data. |

**Never stop :3001, :4000, or the Mongo container**, including in cleanup. The user keeps them running. There is no isolated stack: Next 16 allows one `next dev` per project folder, and the user chose to reuse the running servers. Treat the DB as shared (see Evidence and Cleanup).

The helper is `.claude/skills/verify-travel-planner/scripts/verify.sh`, run from the repo root. Below it is `$V`:

```bash
V=.claude/skills/verify-travel-planner/scripts/verify.sh
```

## Launch

```bash
$V up
```

- Checks Mongo is up and that :4000 is Travel Planner's backend (its cwd is `backend/`). If the backend is down it stops with a message: ask the user to start it.
- If :3001 is free, it starts the frontend (`next dev -p 3001`, log in `.verify-runs/frontend-dev.log`) and leaves it running afterwards. If :3001 is held by anything other than `frontend/`, it stops.
- Ready means `GET :4000/api/health` = 200 **and** `GET :3001/login` = 200. The first compile can take about a minute.
- Opens a run, `.verify-runs/<YYYYMMDD-HHMMSS>/`, and prints its `evidence/` path. Running `up` again reuses the active run.

## Doctor

```bash
$V doctor
```

Read-only. Run it first, and again whenever anything looks off. It checks the port owners by cwd, that dev login is on (NODE_ENV=development), health, that the login page renders, that `act` sees seed trip `tokyo-winter` through `:3001/api`, and that a run is active. Prints `doctor: healthy` or exits 1 with the failing line.

## Drive

**UI: Chrome DevTools MCP (`chrome-devtools` server), the default.** It launches its own Chrome with a separate profile (`~/.cache/chrome-devtools-mcp/chrome-profile`), so it never touches the user's tabs or cookies. Every tool takes a `pageId`, which you get from `new_page` or `list_pages`.

1. **Phone width.** Open a page with `new_page` at `http://localhost:3001/login`. Then call `emulate` with `viewport: "390x844x3,mobile,touch"`. Each `emulate` call replaces every setting, so put all the settings you need in one call. Confirm with `evaluate_script` → `() => window.innerWidth`, which should be `390`, and report the width you got.
2. **Sign in.** The profile is separate, so you usually start signed out. On `/login`, click the Google button (find its uid with `take_snapshot`). In development it signs in as mock User `act`. The profile keeps the cookie between sessions, so check the dev strip first. To switch User, click the button `ทดสอบเป็น <Name>` in the form `สลับผู้ใช้ทดสอบ (เฉพาะตอนพัฒนา)`. This sets cookie `mock-user`.
3. **Seed Users:** `act` (owner of Tokyo, admin), `mint`, `beam`, `ploy`, `n`, and `adam` and `eva` (in no trip). **Seed trips:** `tokyo-winter`, `japan-spring` (multi-city), `khao-yai` (past), `koh-larn` (past, settled).
4. **Find elements by accessible name.** Use `take_snapshot` (the a11y tree, which gives each element a uid), then `click` / `fill` by uid. Don't use coordinates. Take a new snapshot after every action, because old uids go stale. The names are Thai. Stable handles: trip bottom nav `เมนูหลัก` with links `ทริป`, `แผน`, `สถานที่`, `ค่าใช้จ่าย`, `สรุป`. Per-feature handles are in `features/`.
5. **Wait for state, not time.** After a Server Action, use `wait_for` with the text that should appear, or poll inside `evaluate_script`. Never fix a sleep.

**Fallback: Claude in Chrome (`mcp__claude-in-chrome__*`).** Use it only when the test needs the user's real session, such as real Google OAuth, or when the user wants to watch in their own window. Load the `claude-in-chrome` skill first. It **can't set a mobile viewport**: `resize_window` reported success while the viewport stayed at 1512px (maximized window), so a result from it is a desktop-width result.

**API: curl through the web origin** (the same path the browser uses):

```bash
J=$($V login mint)                                  # cookie jar signed in as mint
curl -s -b "$J" http://localhost:3001/api/trips/tokyo-winter/checklist
```

Or, without a jar: `-H "Cookie: mock-user=<id>"`. Use the API to **read back stored state** after a UI action, not to stand in for the UI path you are proving.

## Evidence

Write everything to the run's `evidence/` dir, which `$V up` prints, using file names `<feature-id>-<step>.<ext>`:

- **Before and after.** Save `take_snapshot` with `filePath: "<evidence>/<id>-before.txt"` before the action and `-after.txt` after it. A final screen alone is not proof.
- **Screenshot.** Use `take_screenshot` with `filePath: "<evidence>/<id>-after.png"` (the absolute path) for each key state, and `fullPage: true` when the content is long.
- **Stored value.** Save the read-back as JSON from `curl -b "$J" .../api/...`. Every mutation needs this second, read-only view.
- **Console and network.** On failure, save `list_console_messages` and `list_network_requests` (method, path, status, `error.code`).
- **Standards.** Exercise the real user path. Don't use test-only endpoints, except `/api/dev/login` to sign in, which is the dev sign-in path. No mocks. Report the width you tested. If an entry point listed in `features/` was skipped, say so. Don't claim it was verified through a different path.

## Cleanup

```bash
$V down
```

Closes the run and deletes `.scratch/` (the cookie jars). **The evidence stays** in `.verify-runs/<run>/evidence/`, which git ignores. **The servers keep running.**

Test data lives in the shared dev DB, so:

- Prefix every name you create with `verify-`, for example `verify-ร่ม`. Delete it through the UI (or with an API `DELETE` as the creator) before `down`.
- `$V leftovers` lists `verify-*` documents still in the DB (read-only). `down` prints the same list. Report anything left.
- `$V reseed --user-approved` resets the DB to the 4 seed trips. It **wipes the user's own dev edits**, so run it only after the user says yes in this chat.

## Feature map

`features/README.md` indexes one recipe per user-facing feature. Read the matching file before driving. When you change a feature, update its file. For keeping the map in line with the app, see `/pstack:maintain-verification-skill`.

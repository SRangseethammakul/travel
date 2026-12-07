# Trips list and trip home

`/trips` lists the signed-in User's trips as cards. Opening one shows the trip home, with cards for budget, plan, checklist, documents, members, and activity, plus the bottom nav.

## Sub-features

- `trips-list` shows the User's trips, upcoming first, past trips marked.
- `trips-home` shows the trip home cards for a member.
- `trips-nav` moves between `ทริป` `แผน` `สถานที่` `ค่าใช้จ่าย` `สรุป`, with `aria-current="page"` on the active tab.
- `trips-nonmember` sends a non-member who opens a trip to `/trips`.

## How to get to it (user POV)

- Sign in. You land on `/trips`. Tap a trip card.

## Driving it with chrome-devtools

Preconditions:

- Signed in as `act`.

- **List.** Navigate to `http://localhost:3001/trips`. Page text includes `โตเกียวหน้าหนาว` (tokyo-winter), `เขาใหญ่สุดสัปดาห์`, and `เกาะล้าน`.
- **Open.** Click the Tokyo card. The URL is `/trips/tokyo-winter`, and the nav `เมนูหลัก` shows the link `ทริป` with `aria-current="page"`.
- **Nav.** Click `แผน`. The URL becomes `/trips/tokyo-winter/plan`, and `แผน` is now current.
- **Non-member.** Switch to `ทดสอบเป็น Adam` and navigate to `/trips/tokyo-winter`. You end on `/trips` with no Tokyo card.
- **Read-back.** `curl -s -H "Cookie: mock-user=act" http://localhost:3001/api/trips` lists each trip's `id`.

## Gotchas

- Trip names are Thai. Match on the names in the read-back, not on English ids in the UI.
- The first load of each route compiles in `next dev` and can take several seconds. Wait for the heading.

# Plan and route

The plan tab lays the trip out day by day, with places, transit hops, and lodging nights. The route page (`/trips/<tripId>/route`) edits the multi-city route: which city covers which days, shown in a `ภาพรวม N วัน` overview.

## Sub-features

- `plan-days` switches days through nav `เลือกวัน`, showing that day's items and hops.
- `plan-add-place` adds a place from the pool with `เพิ่ม <place> เข้าวัน <n>`.
- `plan-hop` sets how to reach the next stop (`เพิ่มวิธีไปที่ถัดไป`, radiogroup `วิธีเดินทาง`).
- `plan-lodging` shows lodging nights and the `ลองเช็คอีกที` warnings.
- `route-overview` shows each city and its days in section `ภาพรวม N วัน`. You can edit them (`แก้วันของ <city>`) or delete them (`ลบ <city> ออกจากเส้นทาง`).
- `plan-print` opens the PDF view (`บันทึก PDF แผนการเดินทาง`, `/plan/print`).

## How to get to it (user POV)

- Trip, then bottom nav `แผน`.
- The route editor is linked from the plan or trip home, at `/trips/<tripId>/route`.

## Driving it with chrome-devtools

Preconditions:

- Signed in as `act`. Use `japan-spring` for multi-city and `tokyo-winter` for a single city with lodging.

- **Days.** Navigate to `http://localhost:3001/trips/tokyo-winter/plan`. In nav `เลือกวัน`, click another day. The day heading (h2) changes and the URL carries the day.
- **Route overview.** Navigate to `/trips/japan-spring/route`. The section named `ภาพรวม <N> วัน` lists each city as an h2. Save its text. Read back: `curl -s -H "Cookie: mock-user=act" http://localhost:3001/api/trips/japan-spring/plan`.
- **Print.** Click `บันทึก PDF แผนการเดินทาง`. The print view lists `วันที่ 1` and later days as sections.

## Gotchas

- Creating or moving plan items changes the user's dev data. Use `verify-` names, and delete or move them back afterwards.
- Day numbers count from the trip's `startDate`. Changing trip dates reshuffles days.

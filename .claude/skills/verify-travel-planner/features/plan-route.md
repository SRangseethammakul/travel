# Plan and route

The plan tab lays the trip out day by day, with places, transit hops, and lodging nights. The route page (`/trips/<tripId>/route`) edits the multi-city route: which city covers which days, shown in a `ภาพรวม N วัน` overview.

## Sub-features

- `plan-days` switches days through nav `เลือกวัน`, showing that day's items and hops.
- `plan-add-place` adds a place from the pool with `เพิ่ม <place> เข้าวัน <n>`.
- `plan-hop` sets how to reach the next stop (`เพิ่มวิธีไปที่ถัดไป`, radiogroup `วิธีเดินทาง`).
- `plan-lodging` shows lodging nights and the `ลองเช็คอีกที` warnings.
- `route-overview` shows each city and its days in section `ภาพรวม N วัน`. You can edit them (`แก้วันของ <city>`) or delete them (`ลบ <city> ออกจากเส้นทาง`).
- `plan-print` opens the PDF view (`บันทึก PDF แผนการเดินทาง`, `/plan/print`).
- `plan-reorder` moves a place within its day. Its handle is the time in the time column, button `ย้ายลำดับ <place> เวลา <HH:mm>` (only on places the viewer may edit, only when the day has 2+ items). A drop that needs a new time opens alertdialog `ปรับเวลาให้ตรงลำดับใหม่?` with `ปรับเวลา` / `ยกเลิก`; a drop with no free time shows an error toast (`ไม่มีช่วงเวลาว่างระหว่าง …`).

## How to get to it (user POV)

- Trip, then bottom nav `แผน`.
- The route editor is linked from the plan or trip home, at `/trips/<tripId>/route`.

## Driving it with chrome-devtools

Preconditions:

- Signed in as `act`. Use `japan-spring` for multi-city and `tokyo-winter` for a single city with lodging.

- **Days.** Navigate to `http://localhost:3001/trips/tokyo-winter/plan`. In nav `เลือกวัน`, click another day. The day heading (h2) changes and the URL carries the day.
- **Route overview.** Navigate to `/trips/japan-spring/route`. The section named `ภาพรวม <N> วัน` lists each city as an h2. Save its text. Read back: `curl -s -H "Cookie: mock-user=act" http://localhost:3001/api/trips/japan-spring/plan`.
- **Reorder.** On `/trips/tokyo-winter/plan?day=2` (09:00 วัดเซ็นโซจิ, 11:30 Tokyo Skytree, 18:00 ชาบูบุฟเฟ่ต์), `drag` the handle `ย้ายลำดับ ชาบูบุฟเฟ่ต์ …` onto `ย้ายลำดับ Tokyo Skytree …`. The dialog says it changes to 10:15. The dialog also lists `ลบวิธีไปต่อของ วัดเซ็นโซจิ (เดิน · ~20 นาที · ข้ามสะพานอาซึมะ) เพราะที่ถัดไปเปลี่ยน`, since Sensoji's walk led to Skytree. `ปรับเวลา` saves the time, removes that Hop, and the toast says `ปรับเวลา ชาบูบุฟเฟ่ต์ เป็น 10:15 แล้ว และลบวิธีไปต่อที่ไม่ตรงแล้ว`; `ยกเลิก` puts the list back and keeps the Hop. Keyboard: click a handle, then `ArrowUp` / `ArrowDown`. Read back the day's times from `/api/trips/tokyo-winter/plan`, then put the time back (PATCH `/api/trips/tokyo-winter/plan/t-p5` with `{"time":"18:00","note":"จำกัดเวลา 90 นาที"}` as `act`, and put Sensoji's Hop back with PUT `/api/trips/tokyo-winter/plan/t-p3/hop` and `{"mode":"walk","minutes":20,"note":"ข้ามสะพานอาซึมะ"}`).
- **Print.** Click `บันทึก PDF แผนการเดินทาง`. The print view lists `วันที่ 1` and later days as sections.

## Gotchas

- The dev user strip overflows 390px when the DB has many test Users, which widens the layout viewport (`innerWidth` > 390) and makes `click` miss buttons in bottom sheets. Pass `initScript` to `navigate_page` that sets `max-width:100vw;overflow-x:auto` on form `สลับผู้ใช้ทดสอบ (เฉพาะตอนพัฒนา)`, then check `innerWidth` is 390.
- The `drag` tool sends mouse events, which the reorder handle accepts. To hold a drag mid-way for a screenshot, dispatch `PointerEvent`s from `evaluate_script` and stub `Element.prototype.setPointerCapture` first (synthetic pointers can't be captured).

- Creating or moving plan items changes the user's dev data. Use `verify-` names, and delete or move them back afterwards.
- Day numbers count from the trip's `startDate`. Changing trip dates reshuffles days.

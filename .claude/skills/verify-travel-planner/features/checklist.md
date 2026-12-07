# Checklist

Each trip has a group checklist that every member sees, and a personal checklist that only its owner sees. Members add items, tick them done, assign them, set a due date, and delete them after a confirmation.

## Sub-features

- `checklist-add` adds an item to the group or personal list. It appears at once and is stored.
- `checklist-tick` toggles done. A group item shows `เสร็จโดย <Name>`.
- `checklist-delete` deletes after the `ลบรายการ` confirmation.
- `checklist-scope` switches group/personal with `?scope=personal`. Personal items are visible only to their owner.

## How to get to it (user POV)

- Trip home (`ทริป` tab), then the checklist card, which goes to `/trips/<tripId>/checklist`.

## Driving it with chrome-devtools

Preconditions:

- Signed in as `act` (owner of `tokyo-winter`).
- No item named `verify-ร่มพับ` exists (`$V leftovers`).

- **Open.** Navigate to `http://localhost:3001/trips/tokyo-winter/checklist`. Heading `เช็คลิสต์` shows. Save `take_snapshot` to `checklist-add-before.txt`.
- **Add.** Find the textbox `เพิ่มรายการของกลุ่ม` (label `เพิ่มรายการใหม่`), `fill` it with `verify-ร่มพับ`, and click the button named exactly `เพิ่ม`. The suggestion chips are also called `เพิ่ม <item>`, so don't click those. While the save is pending, every button shows as disabled. Use `wait_for` (or poll in `evaluate_script`) until `main` contains `verify-ร่มพับ` and the button `ลบ verify-ร่มพับ` exists. The new item lands under the heading `เพิ่มเอง`.
- **Proof.** Save `take_snapshot` to `checklist-add-after.txt` and `take_screenshot`. Read back: `curl -s -H "Cookie: mock-user=act" http://localhost:3001/api/trips/tokyo-winter/checklist > checklist-add-stored.json`. It contains `"text":"verify-ร่มพับ"` with `"scope":"group"`.
- **Other member sees it.** `curl -s -H "Cookie: mock-user=mint" .../api/trips/tokyo-winter/checklist` also contains it (group scope).
- **Delete (cleanup).** Click the button named `ลบ verify-ร่มพับ`, then `ลบรายการ` in the dialog. The text disappears. The read-back no longer contains it.

## Gotchas

- The add button is disabled while the input is empty or a save is pending. Type first, then wait for it to enable.
- The delete confirmation is an in-page dialog, not `window.confirm`, so it's safe to click.
- Personal items are filtered by owner on the page. To prove a personal item, read it back as the owner, and as another member to prove it isn't shown to them.

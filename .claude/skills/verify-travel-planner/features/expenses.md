# Expenses and balances

Members record shared expenses (payer, amount in baht, who shares, split method). The app derives each member's net and outstanding balance and shows the same figures on the Expenses, Summary, and SettleUp screens.

## Sub-features

- `expenses-list` lists expenses with the trip total.
- `expenses-add` saves a new expense from `/expenses/new` (button `บันทึก · …`).
- `expenses-split` splits equally or by weights/amounts per member.
- `balances-agree` shows the same money on Trips card, Expenses, Summary, and SettleUp.

## How to get to it (user POV)

- Trip, then bottom nav `ค่าใช้จ่าย`, then the add button, which goes to `/trips/<tripId>/expenses/new`.
- Bottom nav `สรุป` for balances, then `/summary/settle` for transfers.

## Driving it with chrome-devtools

Preconditions:

- Signed in as `act`. The Tokyo seed is untouched: total ฿30,350. Net: Act +14,050, Mint −3,100, Beam −5,800, Ploy −5,150. Outstanding: Act +฿10,950, Mint 0, Beam −฿5,800, Ploy −฿5,150. If not, the user has edited data, so report it and don't reseed.

- **Totals agree.** Open `/trips/tokyo-winter/expenses` and `/trips/tokyo-winter/summary`. Save each page's `take_snapshot`. Both show ฿30,350, and the per-member figures above.
- **Add.** On `/trips/tokyo-winter/expenses/new`, type amount `100` (the large amount input labelled for the amount), set the title (placeholder `เช่น ยากินิคุหลังสถานี`) to `verify-ค่าน้ำ`, keep the equal split, and click `บันทึก · …`. Wait for the list to show `verify-ค่าน้ำ`.
- **Proof.** The read-back `curl -s -H "Cookie: mock-user=act" http://localhost:3001/api/trips/tokyo-winter/expenses` contains it. The Summary total is now ฿30,450 and the per-member shares moved by 100 split among the sharers.
- **Cleanup.** Open the expense and delete it (the creator can delete), and confirm. The totals return to the seed figures.

## Gotchas

- Money shows as `฿4,800` or `฿1,212.50`. Compare the formatted text, or the read-back numbers in baht.
- A `sent` Settlement doesn't change Outstanding until it is `confirmed`.
- The save button stays disabled until amount, title, and sharers are valid.
- A deleted expense linked to a transit removes that link too (see the backend tests).

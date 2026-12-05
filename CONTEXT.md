# Travel Planner

A mobile-first app for group trips: collect places, plan days, record expenses, split costs and settle up.

## Language

### People

**Member**:
A named participant in one **Trip**, with a role (owner, editor, viewer). A Member may exist before any real person has an account linked to it.
_Avoid_: User, participant, friend

**User**:
A real person's account, signed in via LINE or Google. One User can be a **Member** of many Trips.
_Avoid_: Account, member

**Unclaimed Member**:
A **Member** added by someone else that no **User** has linked to yet; expenses can already be recorded in its name.
_Avoid_: Guest, placeholder

**Claim**:
The act of a **User** joining via invite and choosing which **Unclaimed Member** they are, taking over everything recorded in that name.
_Avoid_: Merge, link

**Current Member**:
The **Member** that the signed-in **User** is in the Trip being viewed — the "คุณ" in the UI. Every per-person figure ("my balance", "you owe") is computed from it, never hard-coded.
_Avoid_: Me, self

**Admin**:
A **User** who runs the app and can see every User and Trip from outside any Trip. Being an Admin is not a **Member** role, and gives no rights inside a Trip.
_Avoid_: Owner, superuser, moderator

### Money

**Expense**:
One purchase paid by one **Member** (the payer) or from the **Group Fund**, and split among some Members as **Shares**. One paid from the Group Fund is a Fund Expense and has no payer.
_Avoid_: Bill, transaction, payment

**Share**:
The portion of one **Expense** a given **Member** is responsible for. All Shares of an Expense sum exactly to its amount.
_Avoid_: Split, portion

**Personal Expense**:
Money one **Member** spent only for themself, recorded so they can follow their own trip spending. Only that Member sees it. It has no **Shares** and never affects the group's money (**Net Balance**, **Outstanding**, **Settlements**).
_Avoid_: private expense, solo expense

**Net Balance**:
What a **Member** paid minus the sum of their **Shares**, across all Expenses in the Trip. Positive means they are owed money. Each Share of an Expense paid from the **Group Fund** counts as paid by the Member it belongs to, so such an Expense changes nobody's Net Balance. Not affected by **Settlements** or **Contributions**.
_Avoid_: Balance, total

**Outstanding**:
A **Member**'s **Net Balance** after subtracting **Settlements** that are confirmed. Zero means the Member is fully settled. Settlements that are only sent do not count yet. A closed **Group Fund** is included: what each Member gets back from it or still owes it. An open Group Fund is not.
_Avoid_: Balance, remaining, debt

**Settlement**:
A real money transfer from one **Member** to another to pay down **Outstanding**. It is pending until sent, sent until the receiver confirms it, and only then confirmed. Its amount may be less than the **Suggested Transfer** (paying part now, the rest later), but a pair has at most one sent Settlement at a time.
_Avoid_: Payment, repayment, transfer

**Suggested Transfer**:
A transfer the system proposes, computed from **Outstanding** so the group needs as few transfers as possible. It becomes a **Settlement** once someone acts on it.
_Avoid_: Debt, settlement

**Group Fund** (กองกลาง):
The one shared fund of a Trip, which Members put money into and **Expenses** can be paid from. The app only records it; the **Fund Holder** keeps the real money. Its balance is all **Contributions** minus all Expenses paid from it, and may be negative, meaning the Holder advanced the difference. While it is open it does not affect **Outstanding**; once closed, what is left or missing does.
_Avoid_: Pool, kitty, wallet, budget

**Fund Holder** (คนถือกอง):
The **Member** who keeps the **Group Fund**'s money. They can have any role and may be an **Unclaimed Member**.
_Avoid_: Treasurer, owner, payer

**Contribution** (เงินลงกอง):
Money one **Member** put into the **Group Fund**. It is not spending, so it never counts in the Trip's total, and it is not a **Settlement**.
_Avoid_: Deposit, payment, top-up

**Slip**:
One file that proves money was paid — a transfer slip or a shop receipt. An **Expense** (any payment method) or a **Settlement** may have at most one Slip. It is evidence only and never changes any amount.
_Avoid_: Receipt, proof, attachment

**Expense Photo**:
A picture kept with an **Expense** or a **Personal Expense** to remember what was bought or what happened, e.g. the items from a shopping run. Unlike a **Slip**, it proves nothing and nobody checks it; an Expense can have several.
_Avoid_: Slip, attachment, receipt

### Places and plans

**Place**:
An entry in a Trip's shared library of places someone wants to visit, filed under a city and an **Area**. A Place is not tied to a day.
_Avoid_: Spot, location, activity

**Area**:
A neighbourhood within a city that a **Member** types in themselves, e.g. Shinjuku. It is the main way Places are grouped.
_Avoid_: District, zone, ย่าน as a free label

**Tag**:
A label owned by one **User** that they can reuse across all their Trips and arrange into groups. Once a Tag is on a **Place**, every **Member** of that Trip can see it, but only its owner can rename, regroup or delete it.
_Avoid_: Category, label

**Plan Item**:
One entry on a day's timeline, either a visit to a **Place** at a time or a booked **Transit**. The same Place can appear in many Plan Items.
_Avoid_: Activity, event, schedule

**Transit**:
A booked journey with fixed times, e.g. a flight from BKK to HND. It appears as its own **Plan Item** and can link to documents and an **Expense**.
_Avoid_: Trip, flight, booking

**Hop**:
How people get from one Place **Plan Item** to the next on the same day, e.g. a 15-minute walk. It belongs to the earlier Plan Item and is not booked.
_Avoid_: Leg, transfer, route

**City Leg**:
One part of a multi-city Trip's route: a city plus the range of days spent there, e.g. Kyoto on days 5–6.
_Avoid_: Leg alone, stop, route

**Unscheduled Place**:
A **Place** that has no **Plan Item** yet ("ยังไม่จัดวัน").
_Avoid_: Backlog, unplanned

### Preparation

**Checklist Item**:
One thing to do or bring for a Trip. A group item is visible to every **Member** and may have one Member responsible for it; a personal item is visible only to the Member who owns it.
_Avoid_: Task, todo, checklist (for a single item)

**Due Date**:
The day a **Checklist Item** should be done by. It is optional and belongs to a single item, group or personal, never to a category or the whole list. It is a fixed calendar day with no time, and does not move when the Trip's dates change. It may fall before, during or after the Trip. An item not done by the end of that day is overdue.
_Avoid_: Deadline, reminder, expiry

## Example dialogue

> **Dev:** On the Settle Up screen, who is "คุณ"?
> **Domain expert:** The **Current Member** — whoever is signed in. If Ploy is signed in, she sees what she owes Act and can attach a slip.
> **Dev:** And before Beam joins, can expenses still be split with him?
> **Domain expert:** Yes, Beam is an **Unclaimed Member**. When he opens the invite and **Claims** "Beam", those shares become his.
> **Dev:** Act's **Net Balance** is +฿14,050 and Mint already paid him ฿3,100. What does Act's trip card show?
> **Domain expert:** His **Outstanding**: +฿10,950. The Summary table still shows the **Net Balance** of +฿14,050, because that comes from expenses only.
> **Dev:** And if Beam marked his ฿5,800 as sent but Act hasn't confirmed it?
> **Domain expert:** Beam's **Outstanding** stays −฿5,800 — a sent Settlement does not count yet. The **Settlement** shows "รอยืนยัน" until Act confirms, and only then does Beam reach 0.

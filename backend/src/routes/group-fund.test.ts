/** Group Fund (docs/group-fund.md): every endpoint, error code, role, Fund Expenses, B6, B3, and A2 / A14 / summary agreeing. */
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";

const db = useTestDb();
const app = () => createApp(testConfig);
const TRIP = "kt";
const T = `/api/trips/${TRIP}`;
const K = `${T}/group-fund`;
const m = (k: string) => `${TRIP}:${k}`;
const [A, B, C, D] = [m("act"), m("mint"), m("beam"), m("ploy")];
const UNA = m("una");

/** Trip "kt": act owner (A), mint editor (B), beam editor (C), ploy viewer (D), and an Unclaimed editor. `n` is outside. */
beforeEach(async () => {
  await db.reseed();
  for (const name of ["members", "trips", "expenses", "settlements", "groupFunds", "activities"] as const) {
    await db.db().collection(name).deleteMany(name === "trips" ? { _id: TRIP as never } : { tripId: TRIP });
  }
  const now = new Date();
  await collections.trips().insertOne({
    _id: TRIP, name: "Group Fund trip", destination: "x", startDate: "2026-12-12", endDate: "2026-12-15", budget: null, baseCurrency: "THB", cover: "ink", createdBy: A, createdAt: now, updatedAt: now,
  });
  const member = (userId: string | null, id: string, role: "owner" | "editor" | "viewer", name: string) => ({
    _id: id, tripId: TRIP, userId, displayName: name, role, status: "active" as const, color: "teal" as const, createdAt: now,
  });
  await collections.members().insertMany([
    member("act", A, "owner", "Act"),
    member("mint", B, "editor", "Mint"),
    member("beam", C, "editor", "Beam"),
    member("ploy", D, "viewer", "Ploy"),
    member(null, UNA, "editor", "Una"),
  ]);
});

const get = (path: string, user: string) => request(app()).get(path).set(as(user));
const post = (path: string, user: string, body?: object) => request(app()).post(path).set(as(user)).send(body ?? {});
const patch = (path: string, user: string, body: object) => request(app()).patch(path).set(as(user)).send(body);
const del = (path: string, user: string) => request(app()).delete(path).set(as(user));

const create = (holderId = A, user = "act", extra: object = {}) => post(K, user, { holderId, ...extra });
const contribute = (memberId: string, amount = 300_000, user = "act", note?: string) =>
  post(`${K}/contributions`, user, { memberId, amount, ...(note === undefined ? {} : { note }) });
const expense = (body: object, user = "act") =>
  post(`${T}/expenses`, user, {
    title: "dinner", category: "food", payerId: A, method: "cash", splitMode: "equal", date: "2026-12-12",
    shares: [A, B, C, D].map((memberId) => ({ memberId })), ...body,
  });
const code = (res: request.Response) => res.body.error?.code;

/** Everyone puts in ฿3,000, A is the Holder. */
async function fund() {
  expect((await create()).status).toBe(201);
  for (const id of [A, B, C, D]) expect((await contribute(id)).status).toBe(201);
}

type Out = Record<string, number>;
/** Outstanding of A–D by the three routes that compute it; asserts they agree and sum to 0. */
async function outstanding(): Promise<Out> {
  const bal = await get(`${T}/balances`, "act");
  const sum = await get(`${T}/summary`, "act");
  const byMember = (rows: { member: { id: string }; outstanding: number }[]): Out => Object.fromEntries(rows.map((r) => [r.member.id, r.outstanding]));
  const abcd = (o: Out): Out => Object.fromEntries([A, B, C, D].map((id) => [id, o[id] as number]));
  const fromBalances = abcd(byMember(bal.body.rows));
  expect(abcd(byMember(sum.body.rows))).toEqual(fromBalances);
  for (const [id, user] of [[A, "act"], [B, "mint"], [C, "beam"], [D, "ploy"]] as const) {
    const mine = (await get("/api/trips", user)).body.find((r: { trip: { id: string } }) => r.trip.id === TRIP);
    expect(mine.outstanding).toBe(fromBalances[id]);
  }
  expect(Object.values(fromBalances).reduce((a, b) => a + b, 0)).toBe(0);
  return fromBalances;
}

describe("A18 and B48", () => {
  it("A18: null with no Group Fund; every Member reads; outsiders 404, signed out 401", async () => {
    for (const u of ["act", "mint", "ploy"]) {
      const res = await get(K, u);
      expect(res.status).toBe(200);
      expect(res.body).toBeNull();
    }
    expect((await get(K, "n")).status).toBe(404);
    expect((await request(app()).get(K)).status).toBe(401);
  });

  it("B48: owner and editor create (201 GroupFundView); a viewer gets 403", async () => {
    expect((await create(D, "ploy")).status).toBe(403);
    const res = await create(UNA, "mint", { targetPerMember: 300_000 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      tripId: TRIP, holderId: UNA, targetPerMember: 300_000, status: "open", contributions: [], createdBy: B,
      contributed: 0, spent: 0, balance: 0, canReopen: false,
    });
    expect(res.body.id).toEqual(expect.any(String));
    expect(res.body.rows.map((r: { memberId: string }) => r.memberId).sort()).toEqual([A, B, C, D, UNA].sort());
    expect((await get(K, "ploy")).body.id).toBe(res.body.id);
  });

  it("B48 errors: group_fund_exists 409; unknown_member 400 (other trip, pending, removed); bad bodies 400", async () => {
    await collections.members().updateOne({ _id: C }, { $set: { status: "pending" } });
    await collections.members().updateOne({ _id: D }, { $set: { status: "removed" } });
    for (const holderId of ["tokyo-winter:act", "nobody", C, D]) {
      const res = await create(holderId);
      expect([res.status, code(res)]).toEqual([400, "unknown_member"]);
    }
    for (const body of [{ holderId: A, targetPerMember: null }, { holderId: A, targetPerMember: 0 }, { holderId: A, targetPerMember: 1.5 }, { holderId: A, targetPerMember: "5" }, { holderId: A, extra: 1 }, {}]) {
      expect((await post(K, "act", body)).status).toBe(400);
    }
    expect((await create()).status).toBe(201);
    const again = await create(B);
    expect([again.status, code(again)]).toEqual([409, "group_fund_exists"]);
  });

  it("B49-B54 with no Group Fund: 404 group_fund_not_found", async () => {
    const calls = [
      patch(K, "act", { targetPerMember: 1 }),
      del(K, "act"),
      post(`${K}/contributions`, "act", { memberId: A, amount: 1 }),
      del(`${K}/contributions/x`, "act"),
      post(`${K}/close`, "act"),
      post(`${K}/reopen`, "act"),
    ];
    for (const res of await Promise.all(calls)) expect([res.status, code(res)]).toEqual([404, "group_fund_not_found"]);
  });
});

describe("manager rights: Holder in any role, or an owner", () => {
  it("an editor who created the Group Fund but is not the Holder gets 403 on every write; other editors and outsiders too", async () => {
    await create(D, "mint"); // Holder is the viewer D, created by editor B
    const writes = (user: string) => [
      patch(K, user, { targetPerMember: 1 }),
      del(K, user),
      post(`${K}/contributions`, user, { memberId: A, amount: 1 }),
      del(`${K}/contributions/x`, user),
      post(`${K}/close`, user),
      post(`${K}/reopen`, user),
    ];
    for (const res of await Promise.all(writes("mint"))) expect([res.status, code(res)]).toEqual([403, "forbidden"]);
    for (const res of await Promise.all(writes("beam"))) expect(res.status).toBe(403);
    for (const res of await Promise.all(writes("n"))) expect(res.status).toBe(404);
  });

  it("a viewer who is the Holder manages it; so does the owner", async () => {
    await create(D, "mint");
    expect((await contribute(B, 100_000, "ploy")).status).toBe(201);
    expect((await patch(K, "ploy", { targetPerMember: 500_000 })).body.targetPerMember).toBe(500_000);
    expect((await contribute(C, 100_000, "act")).status).toBe(201);
    expect((await post(`${K}/close`, "ploy")).body.status).toBe("closed");
    expect((await post(`${K}/reopen`, "act")).body.status).toBe("open");
  });
});

describe("B49 change target / Holder, B50 delete", () => {
  it("target set, replaced and removed with null (key absent, never null)", async () => {
    await create();
    expect((await patch(K, "act", { targetPerMember: 300_000 })).body.targetPerMember).toBe(300_000);
    const cleared = await patch(K, "act", { targetPerMember: null });
    expect(cleared.status).toBe(200);
    expect("targetPerMember" in cleared.body).toBe(false);
    expect((await collections.groupFunds().findOne({ tripId: TRIP }))).not.toHaveProperty("targetPerMember");
    expect((await patch(K, "act", { targetPerMember: 0 })).status).toBe(400);
    expect((await patch(K, "act", { foo: 1 })).status).toBe(400);
  });

  it("Holder change: unknown_member 400, ok while unused, group_fund_in_use with a contribution or a Fund Expense; the current Holder is not a change", async () => {
    await create();
    const bad = await patch(K, "act", { holderId: "nobody" });
    expect([bad.status, code(bad)]).toEqual([400, "unknown_member"]);
    expect((await patch(K, "act", { holderId: B })).body.holderId).toBe(B);
    expect((await patch(K, "mint", { holderId: B, targetPerMember: 100 })).status).toBe(200);
    await expense({ fromGroupFund: true, amount: 100_00 }, "act");
    // Fund Expense, no contributions
    const inUse = await patch(K, "act", { holderId: C });
    expect([inUse.status, code(inUse)]).toEqual([409, "group_fund_in_use"]);
    await collections.expenses().deleteMany({ tripId: TRIP });
    await contribute(A, 100);
    const inUse2 = await patch(K, "act", { holderId: C });
    expect([inUse2.status, code(inUse2)]).toEqual([409, "group_fund_in_use"]);
  });

  it("B50: 204 while unused; group_fund_in_use with a contribution or a Fund Expense; then a Group Fund can be created again", async () => {
    await create();
    await contribute(A, 100);
    const used = await del(K, "act");
    expect([used.status, code(used)]).toEqual([409, "group_fund_in_use"]);
    await collections.groupFunds().deleteMany({ tripId: TRIP });
    await create();
    await expense({ fromGroupFund: true, amount: 10_000 });
    expect(code(await del(K, "act"))).toBe("group_fund_in_use");
    await collections.expenses().deleteMany({ tripId: TRIP });
    expect((await del(K, "act")).status).toBe(204);
    expect((await get(K, "act")).body).toBeNull();
    expect((await create(B)).status).toBe(201);
  });
});

describe("B51 / B52 contributions", () => {
  it("adds with a note (blank = absent), shows in rows and totals, records recordedBy", async () => {
    await create();
    const res = await contribute(B, 300_000, "act", "  โอนแล้ว  ");
    expect(res.status).toBe(201);
    expect(res.body.contributions[0]).toMatchObject({ memberId: B, amount: 300_000, note: "โอนแล้ว", recordedBy: A });
    expect(res.body.contributions[0].id).toEqual(expect.any(String));
    const blank = await contribute(C, 100_000, "act", "   ");
    expect("note" in blank.body.contributions[1]).toBe(false);
    expect(blank.body).toMatchObject({ contributed: 400_000, spent: 0, balance: 400_000 });
    expect(blank.body.rows.find((r: { memberId: string }) => r.memberId === B)).toEqual({ memberId: B, contributed: 300_000, share: 0, position: 300_000, settlementEffect: 300_000 });
    expect(blank.body.rows.find((r: { memberId: string }) => r.memberId === A).settlementEffect).toBe(-400_000);
  });

  it("an Unclaimed Member can contribute", async () => {
    await create();
    expect((await contribute(UNA, 5_000)).status).toBe(201);
  });

  it("400: amount 0, negative, decimal, string; note over 200; unknown keys; unknown / pending / removed / other-trip Member", async () => {
    await create();
    await collections.members().updateOne({ _id: C }, { $set: { status: "pending" } });
    await collections.members().updateOne({ _id: D }, { $set: { status: "removed" } });
    for (const amount of [0, -1, 1.5, "100"]) expect((await post(`${K}/contributions`, "act", { memberId: A, amount })).status).toBe(400);
    expect((await contribute(A, 100, "act", "x".repeat(201))).status).toBe(400);
    expect((await post(`${K}/contributions`, "act", { memberId: A, amount: 1, foo: 1 })).status).toBe(400);
    for (const memberId of ["nobody", C, D, "tokyo-winter:act"]) {
      const res = await contribute(memberId);
      expect([res.status, code(res)]).toEqual([400, "unknown_member"]);
    }
  });

  it("closed → group_fund_closed; 500 already → contribution_limit", async () => {
    await create();
    const many = Array.from({ length: 500 }, (_, i) => ({ _id: `c${i}`, memberId: A, amount: 1, recordedBy: A, createdAt: new Date() }));
    await collections.groupFunds().updateOne({ tripId: TRIP }, { $set: { contributions: many } });
    const full = await contribute(A, 1);
    expect([full.status, code(full)]).toEqual([409, "contribution_limit"]);
    await post(`${K}/close`, "act");
    const closed = await contribute(A, 1);
    expect([closed.status, code(closed)]).toEqual([409, "group_fund_closed"]);
  });

  it("B52: deletes a contribution; group_fund_closed when closed; contribution_not_found; member_removed", async () => {
    await create();
    const id = (await contribute(B)).body.contributions[0].id as string;
    const gone = await del(`${K}/contributions/${id}`, "act");
    expect(gone.status).toBe(200);
    expect(gone.body.contributions).toEqual([]);
    const missing = await del(`${K}/contributions/${id}`, "act");
    expect([missing.status, code(missing)]).toEqual([404, "contribution_not_found"]);

    const id2 = (await contribute(B)).body.contributions[0].id as string;
    await collections.members().updateOne({ _id: B }, { $set: { status: "removed" } });
    const removed = await del(`${K}/contributions/${id2}`, "act");
    expect([removed.status, code(removed)]).toEqual([409, "member_removed"]);
    await collections.members().updateOne({ _id: B }, { $set: { status: "active" } });
    await post(`${K}/close`, "act");
    const closed = await del(`${K}/contributions/${id2}`, "act");
    expect([closed.status, code(closed)]).toEqual([409, "group_fund_closed"]);
  });

  it("a contribution never changes the trip total or categories", async () => {
    await create();
    const before = (await get(`${T}/summary`, "act")).body;
    await contribute(B, 999_999);
    const after = (await get(`${T}/summary`, "act")).body;
    expect([after.total, after.byCategory]).toEqual([before.total, before.byCategory]);
  });
});

describe("B53 close / B54 reopen", () => {
  it("close sets closedAt / closedBy; closing twice is group_fund_closed", async () => {
    await create();
    const res = await post(`${K}/close`, "act");
    expect(res.body).toMatchObject({ status: "closed", closedBy: A });
    expect(res.body.closedAt).toEqual(expect.any(String));
    const twice = await post(`${K}/close`, "act");
    expect([twice.status, code(twice)]).toEqual([409, "group_fund_closed"]);
  });

  it("reopen: group_fund_open when open; works and clears closedAt / closedBy; canReopen true while closed", async () => {
    await create();
    expect(code(await post(`${K}/reopen`, "act"))).toBe("group_fund_open");
    expect((await post(`${K}/close`, "act")).body.canReopen).toBe(true);
    const res = await post(`${K}/reopen`, "act");
    expect(res.body.status).toBe("open");
    expect(res.body).not.toHaveProperty("closedAt");
    expect(res.body).not.toHaveProperty("closedBy");
    expect(await collections.groupFunds().findOne({ tripId: TRIP })).not.toHaveProperty("closedAt");
  });

  it("reopen is refused after any Settlement is created, and canReopen says so", async () => {
    await fund();
    await expense({ fromGroupFund: true, amount: 1_320_000 });
    expect((await post(`${K}/close`, "act")).status).toBe(200);
    expect((await get(K, "act")).body.canReopen).toBe(true);
    // B owes ฿300 to A after closing.
    const sent = await post(`${T}/settlements`, "mint", { toId: A });
    expect(sent.status).toBe(201);
    const refused = await post(`${K}/reopen`, "act");
    expect([refused.status, code(refused)]).toEqual([409, "settled_after_close"]);
    expect((await get(K, "act")).body.canReopen).toBe(false);
    expect((await post(`${T}/settlements/${sent.body.id}/confirm`, "act")).status).toBe(200);
    expect(code(await post(`${K}/reopen`, "act"))).toBe("settled_after_close");
  });

  it("a Settlement made before closing does not block reopening", async () => {
    await create();
    await collections.settlements().insertOne({ _id: "old", tripId: TRIP, fromId: B, toId: A, amount: 1, status: "confirmed", createdAt: new Date(Date.now() - 60_000), sentAt: new Date(Date.now() - 60_000), confirmedAt: new Date() });
    await post(`${K}/close`, "act");
    expect((await post(`${K}/reopen`, "act")).status).toBe(200);
  });

  it("reopen: group_fund_holder_removed when the Holder was removed; a pending Holder is fine", async () => {
    await create(C);
    await post(`${K}/close`, "act");
    await collections.members().updateOne({ _id: C }, { $set: { status: "pending" } });
    expect((await get(K, "act")).body.canReopen).toBe(true);
    await collections.members().updateOne({ _id: C }, { $set: { status: "removed" } });
    expect((await get(K, "act")).body.canReopen).toBe(false);
    const res = await post(`${K}/reopen`, "act");
    expect([res.status, code(res)]).toEqual([409, "group_fund_holder_removed"]);
    await collections.members().updateOne({ _id: C }, { $set: { status: "pending" } });
    expect((await post(`${K}/reopen`, "act")).status).toBe(200);
  });
});

describe("test numbers through the API (A, B, C, D put in ฿3,000, A holds)", () => {
  it("leftover: ฿10,000 spent, ฿2,000 left; effects only after closing", async () => {
    await fund();
    const spent = await expense({ fromGroupFund: true, amount: 1_000_000 });
    expect(spent.status).toBe(201);
    const view = (await get(K, "act")).body;
    expect(view).toMatchObject({ contributed: 1_200_000, spent: 1_000_000, balance: 200_000 });
    expect(view.rows.map((r: { memberId: string; position: number; settlementEffect: number }) => [r.memberId, r.position, r.settlementEffect]).sort()).toEqual(
      [[A, 50_000, -150_000], [B, 50_000, 50_000], [C, 50_000, 50_000], [D, 50_000, 50_000], [UNA, 0, 0]].sort(),
    );
    expect(await outstanding()).toEqual({ [A]: 0, [B]: 0, [C]: 0, [D]: 0 });
    const total = (await get(`${T}/summary`, "act")).body.total;
    expect(total).toBe(1_000_000);

    await post(`${K}/close`, "act");
    expect(await outstanding()).toEqual({ [A]: -150_000, [B]: 50_000, [C]: 50_000, [D]: 50_000 });
    expect((await get(`${T}/summary`, "act")).body.total).toBe(1_000_000);
    await post(`${K}/reopen`, "act");
    expect(await outstanding()).toEqual({ [A]: 0, [B]: 0, [C]: 0, [D]: 0 });
  });

  it("short: ฿13,200 spent, balance −฿1,200 (overspending is accepted)", async () => {
    await fund();
    expect((await expense({ fromGroupFund: true, amount: 1_320_000 })).status).toBe(201);
    expect((await get(K, "act")).body.balance).toBe(-120_000);
    await post(`${K}/close`, "act");
    expect(await outstanding()).toEqual({ [A]: 90_000, [B]: -30_000, [C]: -30_000, [D]: -30_000 });
  });

  it("summary items: a Fund Expense is each sharer's own Share as paid, never the Holder's whole amount", async () => {
    await fund();
    const e = (await expense({ fromGroupFund: true, amount: 1_000_000 })).body;
    const rows = (await get(`${T}/summary`, "act")).body.rows as { member: { id: string }; paid: number; share: number; net: number; items: { expenseId: string; paid: number; share: number }[] }[];
    for (const r of rows.filter((x) => x.member.id !== UNA)) {
      expect([r.paid, r.share, r.net]).toEqual([250_000, 250_000, 0]);
      expect(r.items.find((i) => i.expenseId === e.id)).toMatchObject({ paid: 250_000, share: 250_000 });
    }
  });

  it("mixed with a normal Expense paid by B (฿400 by 4): B +300 before closing; closing gives A −1,600, B +800, C +400, D +400", async () => {
    await fund();
    await expense({ fromGroupFund: true, amount: 1_000_000 });
    await expense({ payerId: B, amount: 40_000 }, "mint");
    expect(await outstanding()).toEqual({ [A]: -10_000, [B]: 30_000, [C]: -10_000, [D]: -10_000 });
    await post(`${K}/close`, "act");
    expect(await outstanding()).toEqual({ [A]: -160_000, [B]: 80_000, [C]: 40_000, [D]: 40_000 });
  });

  it("settling the Suggested Transfers after closing brings everyone to 0", async () => {
    await fund();
    await expense({ fromGroupFund: true, amount: 1_320_000 });
    await post(`${K}/close`, "act");
    for (const [user, id] of [["mint", B], ["beam", C], ["ploy", D]] as const) {
      const s = await post(`${T}/settlements`, user, { toId: A });
      expect(s.status).toBe(201);
      expect((await post(`${T}/settlements/${s.body.id}/confirm`, "act")).status).toBe(200);
      expect((await outstanding())[id]).toBe(0);
    }
    expect(await outstanding()).toEqual({ [A]: 0, [B]: 0, [C]: 0, [D]: 0 });
  });

  it("a satang remainder still sums to 0", async () => {
    await fund();
    expect((await expense({ fromGroupFund: true, amount: 1_000_001 })).status).toBe(201);
    await post(`${K}/close`, "act");
    await outstanding();
  });
});

describe("B29 / B30 with fromGroupFund", () => {
  it("B29: payerId is replaced by the Holder; the response carries fromGroupFund: true; Activity says จากกองกลาง", async () => {
    await create(C);
    const res = await expense({ fromGroupFund: true, amount: 40_000, payerId: B }, "mint");
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ fromGroupFund: true, payerId: C, amount: 40_000, currency: "THB", baseAmount: 40_000 });
    const act = await get(`${T}/activity`, "act");
    expect(act.body[0].text).toContain("จากกองกลาง");
  });

  it("B29 fromGroupFund needs an open Group Fund: group_fund_not_found 400 / group_fund_closed 409; false stores no key", async () => {
    const none = await expense({ fromGroupFund: true, amount: 100 });
    expect([none.status, code(none)]).toEqual([400, "group_fund_not_found"]);
    const plain = await expense({ fromGroupFund: false, amount: 100 });
    expect(plain.status).toBe(201);
    expect("fromGroupFund" in plain.body).toBe(false);
    await create();
    await post(`${K}/close`, "act");
    const closed = await expense({ fromGroupFund: true, amount: 100 });
    expect([closed.status, code(closed)]).toEqual([409, "group_fund_closed"]);
  });

  it("the Holder may be pending (payer check is skipped); sharers are still checked", async () => {
    await create(C);
    await collections.members().updateOne({ _id: C }, { $set: { status: "pending" } });
    expect((await expense({ fromGroupFund: true, amount: 100, shares: [{ memberId: A }] })).status).toBe(201);
    const bad = await expense({ fromGroupFund: true, amount: 100, shares: [{ memberId: C }] });
    expect(code(bad)).toBe("unknown_member");
  });

  it("splits in amount and shares modes; the remainder goes to the Holder", async () => {
    await create(A);
    const byAmount = await expense({ fromGroupFund: true, amount: 1000, splitMode: "amount", shares: [{ memberId: A, amount: 600 }, { memberId: B, amount: 400 }] });
    expect(byAmount.status).toBe(201);
    const byShares = await expense({ fromGroupFund: true, amount: 1000, splitMode: "shares", shares: [{ memberId: A, weight: 1 }, { memberId: B, weight: 2 }] });
    expect(byShares.body.shares.reduce((s: number, x: { amount: number }) => s + x.amount, 0)).toBe(1000);
    const odd = await expense({ fromGroupFund: true, amount: 1001, shares: [A, B].map((memberId) => ({ memberId })) });
    expect(odd.body.shares.find((s: { memberId: string }) => s.memberId === A).amount).toBe(501);
    expect((await expense({ fromGroupFund: true, amount: 1000, splitMode: "amount", shares: [{ memberId: A, amount: 1 }] })).status).toBe(400);
  });

  it("B30: move onto the Group Fund and back; payer_required without payerId; Group Fund and balances follow each time", async () => {
    await fund();
    const e = (await expense({ payerId: B, amount: 400_000 }, "mint")).body;
    expect((await get(K, "act")).body.spent).toBe(0);
    expect(await outstanding()).toEqual({ [A]: -100_000, [B]: 300_000, [C]: -100_000, [D]: -100_000 });

    const onto = await patch(`${T}/expenses/${e.id}`, "mint", { fromGroupFund: true });
    expect(onto.body).toMatchObject({ fromGroupFund: true, payerId: A });
    expect((await get(K, "act")).body.spent).toBe(400_000);
    expect(await outstanding()).toEqual({ [A]: 0, [B]: 0, [C]: 0, [D]: 0 });

    const noPayer = await patch(`${T}/expenses/${e.id}`, "mint", { fromGroupFund: false });
    expect([noPayer.status, code(noPayer)]).toEqual([400, "payer_required"]);
    const off = await patch(`${T}/expenses/${e.id}`, "mint", { fromGroupFund: false, payerId: B });
    expect(off.status).toBe(200);
    expect("fromGroupFund" in off.body).toBe(false);
    expect(await collections.expenses().findOne({ _id: e.id })).not.toHaveProperty("fromGroupFund");
    expect((await get(K, "act")).body.spent).toBe(0);
    expect(await outstanding()).toEqual({ [A]: -100_000, [B]: 300_000, [C]: -100_000, [D]: -100_000 });
  });

  it("B30: a missing key keeps the state; a sent payerId is ignored while on the Group Fund", async () => {
    await create(A);
    const e = (await expense({ fromGroupFund: true, amount: 1000 })).body;
    const edited = await patch(`${T}/expenses/${e.id}`, "act", { title: "renamed", payerId: B });
    expect(edited.body).toMatchObject({ title: "renamed", fromGroupFund: true, payerId: A });
  });

  it("B30: moving onto a closed Group Fund is refused; an Expense already on it can still be edited and deleted, and balances recompute", async () => {
    await fund();
    const e = (await expense({ fromGroupFund: true, amount: 1_000_000 })).body;
    const other = (await expense({ payerId: B, amount: 100 }, "mint")).body;
    await post(`${K}/close`, "act");
    const refused = await patch(`${T}/expenses/${other.id}`, "mint", { fromGroupFund: true });
    expect([refused.status, code(refused)]).toEqual([409, "group_fund_closed"]);
    expect((await patch(`${T}/expenses/${e.id}`, "act", { amount: 1_320_000, title: "more" })).status).toBe(200);
    expect(await outstanding()).toEqual({ [A]: 89_975, [B]: -29_925, [C]: -30_025, [D]: -30_025 });
    expect((await del(`${T}/expenses/${e.id}`, "act")).status).toBe(204);
    expect(await outstanding()).toEqual({ [A]: -900_025, [B]: 300_075, [C]: 299_975, [D]: 299_975 });
  });

  it("permissions are the same as a normal Expense: editor edits only their own; viewer cannot add", async () => {
    await create();
    expect((await expense({ fromGroupFund: true, amount: 100 }, "ploy")).status).toBe(403);
    const mine = (await expense({ fromGroupFund: true, amount: 100 }, "mint")).body;
    expect((await patch(`${T}/expenses/${mine.id}`, "beam", { title: "x" })).status).toBe(403);
    expect((await patch(`${T}/expenses/${mine.id}`, "act", { title: "x" })).status).toBe(200);
  });

  it("fromGroupFund with no Group Fund (race after B50) does not crash the balances", async () => {
    await create();
    await expense({ fromGroupFund: true, amount: 1_000_000 });
    await collections.groupFunds().deleteMany({ tripId: TRIP });
    expect(await outstanding()).toEqual({ [A]: 0, [B]: 0, [C]: 0, [D]: 0 });
  });
});

describe("B6 removing a Member", () => {
  const remove = (id: string) => del(`${T}/members/${id}`, "act");

  it("the Holder of an open Group Fund: group_fund_holder; position ≠ 0: group_fund_not_settled", async () => {
    await create();
    const holder = await remove(A);
    expect(holder.status).toBe(409);
    expect(["group_fund_holder", "last_owner"]).toContain(code(holder));
    await patch(K, "act", { holderId: B });
    const holder2 = await remove(B);
    expect([holder2.status, code(holder2)]).toEqual([409, "group_fund_holder"]);
    await contribute(C);
    const owed = await remove(C);
    expect([owed.status, code(owed)]).toEqual([409, "group_fund_not_settled"]);
  });

  it("A4: without include a removed Member is absent; ?include=removed lists them in creation order for an owner and a viewer", async () => {
    await collections.users().updateOne({ _id: "beam" }, { $set: { avatarUrl: "https://pic.example/beam.jpg" } });
    await create();
    await contribute(C, 300_000);
    await expense({ fromGroupFund: true, amount: 300_000, splitMode: "amount", shares: [{ memberId: C, amount: 300_000 }] });
    expect((await remove(C)).status).toBe(204);
    type M = { id: string; status: string };
    const ids = (r: request.Response) => (r.body as M[]).map((x) => x.id);
    expect(ids(await get(`${T}/members`, "act"))).toEqual([A, B, D, UNA]);
    for (const u of ["act", "ploy"]) {
      const res = await get(`${T}/members?include=removed`, u);
      expect(res.status).toBe(200);
      expect(ids(res)).toEqual([A, C, B, D, UNA]); // sorted by createdAt then _id; the fixture shares one createdAt, so beam < mint
      expect((res.body as M[]).find((x) => x.id === C)?.status).toBe("removed");
    }
    const res = await get(`${T}/members?include=removed`, "act");
    const keys = (id: string) => Object.keys((res.body as M[]).find((x) => x.id === id) ?? {}).filter((k) => k !== "avatarUrl").sort();
    expect(keys(C)).toEqual(keys(B));
    expect((res.body as { id: string; avatarUrl?: string }[]).find((x) => x.id === C)?.avatarUrl).toBe("https://pic.example/beam.jpg");
  });

  it("A4: include=all → 400 invalid_input; an outsider → 404", async () => {
    const bad = await get(`${T}/members?include=all`, "act");
    expect([bad.status, code(bad)]).toEqual([400, "invalid_input"]);
    expect((await get(`${T}/members?include=removed`, "n")).status).toBe(404);
  });

  it("APP-24: position < 0 → spent more than put in", async () => {
    await create();
    await contribute(C, 100_000);
    await expense({ fromGroupFund: true, amount: 140_000, splitMode: "amount", shares: [{ memberId: C, amount: 140_000 }] });
    const res = await remove(C);
    expect([res.status, code(res)]).toEqual([409, "group_fund_not_settled"]);
    expect(res.body.error.message).toBe("สมาชิกคนนี้ใช้เงินกองกลางเกินที่ลงไว้ ฿400 ต้องลงเงินเพิ่มหรือปิดกองก่อนนำออก");
  });

  it("APP-24: position > 0 without Shares → return the money and delete the contribution, or close", async () => {
    await create();
    await contribute(C, 100_000);
    const res = await remove(C);
    expect([res.status, code(res)]).toEqual([409, "group_fund_not_settled"]);
    expect(res.body.error.message).toBe("สมาชิกคนนี้ยังมีเงินในกองกลาง ฿1,000 ต้องคืนเงินแล้วลบรายการเงินลงกอง หรือปิดกองก่อนนำออก");
  });

  it("APP-24: position > 0 with Shares → close the Group Fund", async () => {
    await create();
    await contribute(C, 100_000);
    await expense({ fromGroupFund: true, amount: 40_000, splitMode: "amount", shares: [{ memberId: C, amount: 40_000 }] });
    const res = await remove(C);
    expect([res.status, code(res)]).toEqual([409, "group_fund_not_settled"]);
    expect(res.body.error.message).toBe("สมาชิกคนนี้ยังมีเงินในกองกลาง ฿600 ต้องปิดกองก่อนนำออก");
  });

  it("position 0 with a past contributor is soft-removed (still named); never involved is deleted", async () => {
    await create();
    await contribute(C, 300_000);
    await expense({ fromGroupFund: true, amount: 300_000, splitMode: "amount", shares: [{ memberId: C, amount: 300_000 }] }); // position 0
    expect((await remove(C)).status).toBe(204);
    expect((await collections.members().findOne({ _id: C }))?.status).toBe("removed");
    expect((await remove(UNA)).status).toBe(204);
    expect(await collections.members().findOne({ _id: UNA })).toBeNull();
    const rows = (await get(K, "act")).body.rows as { memberId: string }[];
    expect(rows.map((r) => r.memberId)).toContain(C); // removed, but still has contributed / share figures
    expect(rows.map((r) => r.memberId)).not.toContain(UNA); // hard-deleted
  });

  describe("APP-32: a sent Settlement to or from the Member blocks removal", () => {
    const sentRow = (id: string, fromId: string, toId: string) =>
      collections.settlements().insertOne({ _id: id, tripId: TRIP, fromId, toId, amount: 10_000, status: "sent", createdAt: new Date(), sentAt: new Date() });
    const members = async () => (await collections.members().find({ tripId: TRIP }).toArray()).map((x) => [x._id, x.status]);
    const activities = () => collections.activities().countDocuments({ tripId: TRIP });

    it("the sender (Outstanding 0) is refused, nothing written, no Activity", async () => {
      await sentRow("s1", B, A);
      const before = [await members(), await activities()];
      const res = await remove(B);
      expect([res.status, code(res)]).toEqual([409, "settlement_unconfirmed"]);
      expect(res.body.error.message).toBe("มีการโอนที่ยังไม่ยืนยันกับสมาชิกคนนี้ ต้องยืนยันก่อนนำออก");
      expect([await members(), await activities()]).toEqual(before);
    });

    it("the receiver (Outstanding 0) is refused, nothing written, no Activity", async () => {
      await sentRow("s2", A, B);
      const before = [await members(), await activities()];
      const res = await remove(B);
      expect([res.status, code(res)]).toEqual([409, "settlement_unconfirmed"]);
      expect([await members(), await activities()]).toEqual(before);
    });

    it("a non-owner is refused with 403 before this check", async () => {
      await sentRow("s3", B, A);
      expect((await del(`${T}/members/${B}`, "mint")).status).toBe(403);
    });

    it("allowed once nothing is sent any more and Outstanding is 0 (confirm, then pay back, confirm)", async () => {
      await sentRow("s5", B, A);
      expect(code(await remove(B))).toBe("settlement_unconfirmed");
      expect((await post(`${T}/settlements/s5/confirm`, "act")).status).toBe(200); // B +฿100, A −฿100
      expect(code(await remove(B))).toBe("outstanding_not_zero");
      const back = await post(`${T}/settlements`, "act", { toId: B, amount: 10_000 });
      expect(back.status).toBe(201);
      expect((await post(`${T}/settlements/${back.body.id}/confirm`, "mint")).status).toBe(200);
      expect((await remove(B)).status).toBe(204);
    });

    it("a sent Settlement between two other Members does not block", async () => {
      await sentRow("s4", C, A);
      expect((await remove(B)).status).toBe(204);
    });
  });

  it("a Member with a figure stays in rows after removal; closed Group Fund: Outstanding gates removal", async () => {
    await fund();
    await expense({ fromGroupFund: true, amount: 1_000_000 });
    await post(`${K}/close`, "act");
    const res = await remove(B);
    expect([res.status, code(res)]).toEqual([409, "outstanding_not_zero"]);
  });
});

describe("B3 delete trip, Claim, privacy", () => {
  it("deleting the trip leaves no groupFunds document", async () => {
    await create();
    await contribute(A);
    expect((await del(T, "act")).status).toBe(204);
    expect(await collections.groupFunds().countDocuments({ tripId: TRIP })).toBe(0);
  });

  it("another trip's Group Fund cannot be read or changed through this trip", async () => {
    await create();
    const id = (await contribute(A)).body.contributions[0].id as string;
    expect((await get("/api/trips/tokyo-winter/group-fund", "act")).body).toBeNull();
    expect((await del(`/api/trips/tokyo-winter/group-fund/contributions/${id}`, "act")).status).toBe(404);
    expect((await get(K, "n")).status).toBe(404);
  });

  it("Claiming an Unclaimed Member keeps their contributions (they reference the Member id)", async () => {
    await create();
    await contribute(UNA, 5_000);
    await collections.members().updateOne({ _id: UNA }, { $set: { userId: "n" } });
    const view = (await get(K, "n")).body;
    expect(view.contributions[0].memberId).toBe(UNA);
  });
});

describe("Activity", () => {
  it("records create, contribution, delete contribution, close, reopen and delete as type settlement with refId null", async () => {
    await create();
    const c = (await contribute(B, 300_000)).body.contributions[0].id as string;
    await del(`${K}/contributions/${c}`, "act");
    await post(`${K}/close`, "act");
    await post(`${K}/reopen`, "act");
    await del(K, "act");
    const rows = await collections.activities().find({ tripId: TRIP }).sort({ createdAt: 1, _id: 1 }).toArray();
    expect(rows.every((r) => r.type === "settlement" && r.refId === null)).toBe(true);
    expect(rows.map((r) => r.text)).toEqual([
      "ตั้งกองกลาง ให้ Act ถือกอง",
      "รับเงินเข้ากองกลางจาก Mint ฿3,000",
      "ลบรายการเงินลงกองของ Mint ฿3,000",
      "ปิดกองกลาง",
      "เปิดกองกลางอีกครั้ง",
      "ลบกองกลาง",
    ]);
  });
});

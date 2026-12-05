/**
 * QA: Group Fund (กองกลาง) — docs/group-fund.md "Decisions", "Money rules", "API" (A18, B48–B54, B29/B30 fromGroupFund, B6).
 * Black-box: supertest against createApp + memory Mongo; expected figures are worked out by hand from the
 * "Test numbers" table, not read from the implementation. Own trip `qa-gf` (never the seed figures).
 *
 * Members of `qa-gf`: A act (owner) · B mint (editor) · C beam (editor) · D ploy (viewer) · U una (Unclaimed editor).
 * `n` is outside the trip. Tokyo (seed) is "another trip".
 * Tests marked `// GF-BUG-n` fail on purpose (see docs/qa/api-report.md).
 */
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";
import { addN, expectError, mid, setMember, T as TOKYO } from "./qa-helpers.js";

const db = useTestDb();
const app = () => createApp(testConfig);
const TRIP = "qa-gf";
const P = `/api/trips/${TRIP}`;
const F = `${P}/group-fund`;
const m = (k: string) => mid(TRIP, k);
const [A, B, C, D, U] = [m("act"), m("mint"), m("beam"), m("ploy"), m("una")];
const FOUR = [A, B, C, D];

beforeEach(async () => {
  await db.reseed();
  // GF-BUG-1: seed() does not wipe `groupFunds`, so a reseed leaves them behind; clear them here to keep tests independent.
  await collections.groupFunds().deleteMany({});
  const now = new Date();
  await collections.trips().insertOne({
    _id: TRIP, name: "Group Fund QA", destination: "x", startDate: "2026-12-12", endDate: "2026-12-15", budget: null, baseCurrency: "THB", cover: "ink", createdBy: A, createdAt: now, updatedAt: now,
  });
  const member = (userId: string | null, id: string, role: "owner" | "editor" | "viewer", name: string) => ({
    _id: id, tripId: TRIP, userId, displayName: name, role, status: "active" as const, color: "teal" as const, createdAt: now,
  });
  await collections.members().insertMany([
    member("act", A, "owner", "Act"),
    member("mint", B, "editor", "Mint"),
    member("beam", C, "editor", "Beam"),
    member("ploy", D, "viewer", "Ploy"),
    member(null, U, "editor", "Una"),
  ]);
});

const get = (path: string, user?: string) => (user ? request(app()).get(path).set(as(user)) : request(app()).get(path));
const post = (path: string, user: string | null, body: object = {}) => {
  const r = request(app()).post(path);
  return (user ? r.set(as(user)) : r).send(body);
};
const patch = (path: string, user: string | null, body: object) => {
  const r = request(app()).patch(path);
  return (user ? r.set(as(user)) : r).send(body);
};
const del = (path: string, user: string | null) => {
  const r = request(app()).delete(path);
  return user ? r.set(as(user)) : r;
};

const create = (holderId = A, user = "act", extra: object = {}) => post(F, user, { holderId, ...extra });
const contribute = (memberId: string, amount = 300_000, user = "act", extra: object = {}) => post(`${F}/contributions`, user, { memberId, amount, ...extra });
const close = (user = "act") => post(`${F}/close`, user);
const reopen = (user = "act") => post(`${F}/reopen`, user);
const view = async (user = "act") => (await get(F, user)).body;
const fundExpense = (body: object = {}, user = "act") =>
  post(`${P}/expenses`, user, {
    title: "dinner", category: "food", payerId: A, fromGroupFund: true, method: "cash", splitMode: "equal", date: "2026-12-12",
    shares: FOUR.map((memberId) => ({ memberId })), amount: 1_000_000, ...body,
  });
const normalExpense = (body: object = {}, user = "act") => fundExpense({ fromGroupFund: undefined, ...body }, user);
const code = (res: request.Response) => res.body?.error?.code;

async function ok<T extends request.Response>(res: T): Promise<T> {
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return res;
}

/** ฿3,000 from each of A–D into a Group Fund held by A. */
async function fund(holder = A) {
  await ok(await create(holder));
  for (const id of FOUR) await ok(await contribute(id));
}

type Out = Record<string, number>;
const byMember = (rows: { member: { id: string }; outstanding: number }[]): Out => Object.fromEntries(rows.map((r) => [r.member.id, r.outstanding]));
const pick = (o: Out): Out => Object.fromEntries(FOUR.map((id) => [id, o[id] as number]));
const sum = (o: Out) => Object.values(o).reduce((a, b) => a + b, 0);

/** Outstanding of A–D; asserts A2 (trips list), A14 (balances) and the summary agree and the total is 0. */
async function outstanding(): Promise<Out> {
  const bal = pick(byMember((await get(`${P}/balances`, "act")).body.rows));
  const summary = pick(byMember((await get(`${P}/summary`, "act")).body.rows));
  expect(summary).toEqual(bal);
  for (const [id, user] of [[A, "act"], [B, "mint"], [C, "beam"], [D, "ploy"]] as const) {
    const mine = (await get("/api/trips", user)).body.find((r: { trip: { id: string } }) => r.trip.id === TRIP);
    expect(mine.outstanding, `A2 for ${id}`).toBe(bal[id]);
  }
  expect(sum(bal)).toBe(0);
  return bal;
}
const zero: Out = { [A]: 0, [B]: 0, [C]: 0, [D]: 0 };
const eff = (v: { rows: { memberId: string; settlementEffect: number }[] }) => Object.fromEntries(v.rows.map((r) => [r.memberId, r.settlementEffect]));

// ---------------------------------------------------------------------------------------------------------------------
describe("3.1 permission matrix — A18, B48–B54", () => {
  it("A18: every active role reads (null before it exists); outsider 404; signed out 401", async () => {
    for (const u of ["act", "mint", "beam", "ploy"]) {
      const res = await get(F, u);
      expect(res.status).toBe(200);
      expect(res.body).toBeNull();
    }
    await ok(await create());
    for (const u of ["act", "mint", "beam", "ploy"]) {
      const res = await get(F, u);
      expect(res.status, u).toBe(200);
      expect(res.body.id).toBeTruthy();
    }
    expectError(await get(F, "n"), 404);
    expect((await get(F)).status).toBe(401);
  });

  it("a pending or removed Member is treated as outside: 404 on A18 and every write", async () => {
    await ok(await create());
    for (const status of ["pending", "removed"] as const) {
      await setMember(C, { status });
      expectError(await get(F, "beam"), 404);
      expectError(await post(`${F}/contributions`, "beam", { memberId: A, amount: 100 }), 404);
      expectError(await post(F, "beam", { holderId: A }), 404);
      expectError(await close("beam"), 404);
    }
  });

  it("B48: owner and editor create (201); viewer 403; outsider 404; signed out 401", async () => {
    expectError(await create(A, "ploy"), 403);
    expectError(await create(A, "n"), 404);
    expect((await post(F, null, { holderId: A })).status).toBe(401);
    expect((await get(F, "act")).body).toBeNull();
    expect((await create(B, "beam")).status).toBe(201); // editor
    await ok(await del(F, "act"));
    expect((await create(A, "act")).status).toBe(201); // owner
  });

  it("B48 returns 201 GroupFundView: id (not _id), open, createdBy = creator, no closed fields, no target key", async () => {
    const res = await create(B, "beam");
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ tripId: TRIP, holderId: B, status: "open", createdBy: C, contributions: [], contributed: 0, spent: 0, balance: 0, canReopen: false });
    expect(res.body).not.toHaveProperty("_id");
    for (const k of ["targetPerMember", "closedAt", "closedBy"]) expect(res.body, k).not.toHaveProperty(k);
    expect(res.body.rows.map((r: { memberId: string }) => r.memberId).sort()).toEqual([A, B, C, D, U].sort());
    expect(typeof res.body.createdAt).toBe("string");
  });

  // Writes B49–B54 as each user, Fund held by B (editor). Manager = Holder (any role) or an owner.
  const WRITES = [
    ["B49 PATCH", (u: string | null) => patch(F, u, { targetPerMember: 100_000 })],
    ["B50 DELETE", (u: string | null) => del(F, u)],
    ["B51 contribution", (u: string | null) => post(`${F}/contributions`, u, { memberId: A, amount: 100_000 })],
    ["B52 delete contribution", (u: string | null) => del(`${F}/contributions/nope`, u)],
    ["B53 close", (u: string | null) => post(`${F}/close`, u)],
    ["B54 reopen", (u: string | null) => post(`${F}/reopen`, u)],
  ] as const;

  it("non-manager (editor who is not the Holder, other viewer) → 403 on B49–B54 and nothing changes", async () => {
    await ok(await create(B, "beam")); // beam (editor) created it, mint (editor) is the Holder
    await ok(await contribute(A, 100_000, "mint"));
    const before = await view();
    for (const user of ["beam", "ploy"]) {
      for (const [, call] of WRITES) expectError(await call(user), 403);
    }
    expect(await view()).toEqual(before);
  });

  it("editor who created the Group Fund but is not the Holder is not a manager (decision 2.10)", async () => {
    await ok(await create(B, "beam"));
    expectError(await patch(F, "beam", { targetPerMember: 100 }), 403);
    expectError(await contribute(C, 100, "beam"), 403);
    expectError(await del(F, "beam"), 403);
  });

  it("outsider → 404 and signed out → 401 on every write", async () => {
    await ok(await create(B));
    for (const [name, call] of WRITES) {
      expectError(await call("n"), 404);
      expect((await call(null)).status, name).toBe(401);
    }
  });

  it("no Group Fund yet → 404 group_fund_not_found on B49–B54 (manager), 403 for a non-manager is not reachable", async () => {
    for (const [name, call] of WRITES) {
      const res = await call("act");
      expect(res.status, name).toBe(404);
      expect(code(res), name).toBe("group_fund_not_found");
    }
  });

  for (const [label, user, holder] of [
    ["owner who is not the Holder", "act", B],
    ["Holder who is an editor", "mint", B],
    ["Holder who is a viewer", "ploy", D],
  ] as const) {
    it(`${label} can run the whole life cycle: contribute, patch, delete contribution, close, reopen, delete`, async () => {
      await ok(await create(holder, "act"));
      const c = await ok(await contribute(C, 120_000, user));
      expect(c.status).toBe(201);
      const id = c.body.contributions[0].id as string;
      expect((await patch(F, user, { targetPerMember: 300_000 })).status).toBe(200);
      const d = await del(`${F}/contributions/${id}`, user);
      expect(d.status).toBe(200);
      expect(d.body.contributions).toEqual([]);
      expect((await close(user)).body.status).toBe("closed");
      expect((await reopen(user)).body.status).toBe("open");
      expect((await del(F, user)).status).toBe(204);
      expect(await view()).toBeNull();
    });
  }

  it("a viewer who is the Holder can read and manage; a viewer who is not the Holder only reads (and still cannot be a payer-of-record of an Expense)", async () => {
    await ok(await create(D));
    expect((await contribute(A, 1000, "ploy")).status).toBe(201);
    await setMember(C, { role: "viewer" }); // another viewer
    expectError(await contribute(A, 1000, "beam"), 403);
    expect((await get(F, "beam")).status).toBe(200);
    // viewer cannot create an Expense, so cannot spend from the fund
    expectError(await fundExpense({}, "ploy"), 403);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.2 Test numbers through the API", () => {
  it("Leftover: ฿10,000 spent of ฿12,000 → balance ฿2,000, position +฿500 each, effect A −฿1,500 / others +฿500", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_000_000 }));
    const open = await view();
    expect(open).toMatchObject({ contributed: 1_200_000, spent: 1_000_000, balance: 200_000, status: "open" });
    for (const r of open.rows.filter((r: { memberId: string }) => FOUR.includes(r.memberId))) {
      expect(r).toMatchObject({ contributed: 300_000, share: 250_000, position: 50_000 });
    }
    expect(eff(open)).toMatchObject({ [A]: -150_000, [B]: 50_000, [C]: 50_000, [D]: 50_000 });
    // open: no effect on Outstanding
    expect(await outstanding()).toEqual(zero);
    const closed = (await close()).body;
    expect(closed).toMatchObject({ status: "closed", balance: 200_000, canReopen: true });
    expect(closed.closedBy).toBe(A);
    expect(typeof closed.closedAt).toBe("string");
    expect(await outstanding()).toEqual({ [A]: -150_000, [B]: 50_000, [C]: 50_000, [D]: 50_000 });
  });

  it("Short: ฿13,200 spent of ฿12,000 → balance −฿1,200, position −฿300 each, effect A +฿900 / others −฿300", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_320_000 }));
    const open = await view();
    expect(open).toMatchObject({ contributed: 1_200_000, spent: 1_320_000, balance: -120_000 });
    for (const r of open.rows.filter((r: { memberId: string }) => FOUR.includes(r.memberId))) expect(r).toMatchObject({ share: 330_000, position: -30_000 });
    expect(eff(open)).toMatchObject({ [A]: 90_000, [B]: -30_000, [C]: -30_000, [D]: -30_000 });
    expect(await outstanding()).toEqual(zero);
    await ok(await close());
    expect(await outstanding()).toEqual({ [A]: 90_000, [B]: -30_000, [C]: -30_000, [D]: -30_000 });
  });

  it("the Fund Expense itself: payerId = Holder, fromGroupFund true, Net Balance unchanged by it", async () => {
    await fund(B); // Holder B
    const res = await fundExpense({ amount: 1_000_000 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ fromGroupFund: true, payerId: B, currency: "THB", baseAmount: 1_000_000 });
    const bal = (await get(`${P}/balances`, "act")).body;
    for (const r of bal.rows) expect(r.net, r.member.id).toBe(0);
  });

  it("view shape: contributions[] have id/memberId/amount/recordedBy/createdAt; note kept, blank note absent", async () => {
    await ok(await create(A, "act", { targetPerMember: 300_000 }));
    await ok(await contribute(B, 100_000, "act", { note: "  โอนแล้ว  " }));
    const res = await contribute(C, 200_000, "act", { note: "   " });
    const [first, second] = res.body.contributions;
    expect(first).toMatchObject({ memberId: B, amount: 100_000, recordedBy: A, note: "โอนแล้ว" });
    expect(first).not.toHaveProperty("_id");
    expect(typeof first.id).toBe("string");
    expect(typeof first.createdAt).toBe("string");
    expect(second).not.toHaveProperty("note");
    expect(res.body.targetPerMember).toBe(300_000);
  });

  it("B49: null removes the target (key absent, never null); other Holder allowed while unused", async () => {
    await ok(await create(A, "act", { targetPerMember: 300_000 }));
    const res = await patch(F, "act", { targetPerMember: null, holderId: B });
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("targetPerMember");
    expect(res.body.holderId).toBe(B);
  });

  it("contributions never show 'closedAt' while open; reopen removes closedAt and closedBy", async () => {
    await fund();
    await ok(await close());
    const open = (await reopen()).body;
    expect(open.status).toBe("open");
    expect(open).not.toHaveProperty("closedAt");
    expect(open).not.toHaveProperty("closedBy");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.3 Outstanding sums to 0 and A2 / A14 / summary agree after every step", () => {
  it("long walk: create, contribute, Fund Expense, normal Expense, close, settle, edit, delete", async () => {
    const check = async (expected?: Out) => {
      const o = await outstanding();
      if (expected) expect(o).toEqual(expected);
    };
    await ok(await create());
    await check(zero);
    for (const id of FOUR) {
      await ok(await contribute(id));
      await check(zero);
    }
    await ok(await fundExpense({ amount: 1_000_000 }));
    await check(zero);
    // ฿400 paid by B, split by 4: B +฿300, others −฿100 (docs/group-fund.md 5.3)
    const e = await ok(await normalExpense({ payerId: B, amount: 40_000, title: "taxi" }, "mint"));
    await check({ [A]: -10_000, [B]: 30_000, [C]: -10_000, [D]: -10_000 });
    await ok(await close());
    // 5.4: A −฿1,600, B +฿800, C +฿400, D +฿400
    await check({ [A]: -160_000, [B]: 80_000, [C]: 40_000, [D]: 40_000 });
    // editing a normal Expense still works on a closed Group Fund
    await ok(await patch(`${P}/expenses/${e.body.id}`, "mint", { amount: 80_000 }));
    // B paid ฿800, Share ฿200 → net +฿600; plus closed-fund effect +฿500 → +฿1,100; A −฿1,500 − ฿200; C, D −฿200 + ฿500
    await check({ [A]: -170_000, [B]: 110_000, [C]: 30_000, [D]: 30_000 });
    // settle part of it
    const s = await ok(await post(`${P}/settlements`, "act", { toId: B }));
    await check(); // sent: not counted
    await ok(await post(`${P}/settlements/${s.body.id}/confirm`, "mint"));
    await check();
    await ok(await del(`${P}/expenses/${e.body.id}`, "mint"));
    await check();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.4 Fund Expense in equal, amount and shares modes", () => {
  type R = { memberId: string; contributed: number; share: number; position: number; settlementEffect: number };
  const rowOf = (v: { rows: R[] }, id: string) => v.rows.find((r) => r.memberId === id)!;

  async function expectConsistent(expenseBody: { amount: number; shares: { memberId: string; amount: number }[] }) {
    const v = await view();
    const bySharer = new Map(expenseBody.shares.map((s) => [s.memberId, s.amount]));
    expect(expenseBody.shares.reduce((a, s) => a + s.amount, 0)).toBe(expenseBody.amount);
    expect(v.spent).toBe(expenseBody.amount);
    for (const id of FOUR) {
      const r = rowOf(v, id);
      expect(r.share, id).toBe(bySharer.get(id) ?? 0);
      expect(r.position, id).toBe(300_000 - (bySharer.get(id) ?? 0));
    }
    expect(v.rows.reduce((a: number, r: R) => a + r.share, 0)).toBe(expenseBody.amount);
    expect(v.rows.reduce((a: number, r: R) => a + r.settlementEffect, 0)).toBe(0);
    await ok(await close());
    expect(await outstanding()).toEqual(pick(eff(await view())));
  }

  it("equal with a satang remainder: ฿100.01 over 4 → shares differ by at most 1 satang and sum exactly", async () => {
    await fund();
    const res = await ok(await fundExpense({ amount: 10_001 }));
    const amounts = res.body.shares.map((s: { amount: number }) => s.amount);
    expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
    await expectConsistent(res.body);
  });

  it("equal among 3 of the 4 Members: the 4th has share 0 and position +฿3,000", async () => {
    await fund();
    const res = await ok(await fundExpense({ amount: 90_000, shares: [A, B, C].map((memberId) => ({ memberId })) }));
    expect(res.body.shares.map((s: { amount: number }) => s.amount)).toEqual([30_000, 30_000, 30_000]);
    expect(rowOf(await view(), D)).toMatchObject({ share: 0, position: 300_000 });
    await expectConsistent(res.body);
  });

  it("amount mode: exact shares 5,000 / 3,000 / 2,000 satang-baht", async () => {
    await fund();
    const res = await ok(
      await fundExpense({ splitMode: "amount", amount: 1_000_000, shares: [{ memberId: A, amount: 500_000 }, { memberId: B, amount: 300_000 }, { memberId: C, amount: 200_000 }] }),
    );
    const v = await view();
    expect(rowOf(v, A)).toMatchObject({ share: 500_000, position: -200_000 });
    expect(rowOf(v, C)).toMatchObject({ share: 200_000, position: 100_000 });
    expect(rowOf(v, D)).toMatchObject({ share: 0, position: 300_000 });
    await expectConsistent(res.body);
  });

  it("amount mode: shares that do not sum to the amount → 400 and the Group Fund is unchanged", async () => {
    await fund();
    expectError(await fundExpense({ splitMode: "amount", amount: 1_000_000, shares: [{ memberId: A, amount: 500_000 }, { memberId: B, amount: 499_999 }] }), 400);
    expect((await view()).spent).toBe(0);
  });

  it("shares (weight) mode with a remainder: weights 1:2:3 of ฿10,000.01", async () => {
    await fund();
    const res = await ok(
      await fundExpense({ splitMode: "shares", amount: 1_000_001, shares: [{ memberId: A, weight: 1 }, { memberId: B, weight: 2 }, { memberId: C, weight: 3 }] }),
    );
    const [a, b, c] = res.body.shares.map((s: { amount: number }) => s.amount);
    // floor(1000001/6)=166666 → ±1 satang of 166,667 / 333,333 / 500,000
    expect(Math.abs(a - 166_667)).toBeLessThanOrEqual(1);
    expect(Math.abs(b - 333_333)).toBeLessThanOrEqual(1);
    expect(Math.abs(c - 500_000)).toBeLessThanOrEqual(1);
    await expectConsistent(res.body);
  });

  it("a sharer who never contributed: position is negative, Holder effect covers it", async () => {
    await ok(await create());
    await ok(await contribute(A, 1_000_000)); // only the Holder contributed
    await ok(await fundExpense({ amount: 400_000 })); // 100,000 each
    const v = await view();
    expect(rowOf(v, B)).toMatchObject({ contributed: 0, share: 100_000, position: -100_000 });
    expect(v.balance).toBe(600_000);
    // A: position 900,000 − 600,000 = +300,000 ; B, C, D −100,000
    expect(eff(v)).toMatchObject({ [A]: 300_000, [B]: -100_000, [C]: -100_000, [D]: -100_000 });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.5 payerId is ignored; moving an Expense onto and off the Group Fund", () => {
  it("payerId sent with fromGroupFund: true is ignored (Holder is stored); payerId is still required", async () => {
    await fund(C); // Holder C
    const res = await ok(await fundExpense({ payerId: D }));
    expect(res.body.payerId).toBe(C);
    const noPayer = await fundExpense({ payerId: undefined });
    expectError(noPayer, 400);
  });

  it("PATCH payerId on a Fund Expense is ignored too (payerId follows the Holder)", async () => {
    await fund();
    const e = await ok(await fundExpense());
    const res = await patch(`${P}/expenses/${e.body.id}`, "act", { payerId: D });
    expect(res.status).toBe(200);
    expect(res.body.payerId).toBe(A);
    expect(res.body.fromGroupFund).toBe(true);
  });

  it("normal → Group Fund → normal updates the Group Fund and the balances each time", async () => {
    await fund();
    const e = await ok(await normalExpense({ payerId: B, amount: 400_000 })); // B paid ฿4,000 split 4
    expect(await outstanding()).toEqual({ [A]: -100_000, [B]: 300_000, [C]: -100_000, [D]: -100_000 });
    expect((await view()).spent).toBe(0);

    const moved = await ok(await patch(`${P}/expenses/${e.body.id}`, "act", { fromGroupFund: true }));
    expect(moved.body).toMatchObject({ fromGroupFund: true, payerId: A });
    expect(await outstanding()).toEqual(zero); // Net Balance back to 0
    const v = await view();
    expect(v).toMatchObject({ spent: 400_000, balance: 800_000 });

    // off again: real payer required
    const noPayer = await patch(`${P}/expenses/${e.body.id}`, "act", { fromGroupFund: false });
    expect(noPayer.status).toBe(400);
    expect(code(noPayer)).toBe("payer_required");
    expect((await view()).spent).toBe(400_000);

    const back = await ok(await patch(`${P}/expenses/${e.body.id}`, "act", { fromGroupFund: false, payerId: C }));
    expect(back.body.payerId).toBe(C);
    expect(back.body).not.toHaveProperty("fromGroupFund"); // true or absent, never false
    expect((await view())).toMatchObject({ spent: 0, balance: 1_200_000 });
    expect(await outstanding()).toEqual({ [A]: -100_000, [B]: -100_000, [C]: 300_000, [D]: -100_000 });
  });

  it("a missing fromGroupFund key keeps an Expense where it is; false on a normal Expense changes nothing", async () => {
    await fund();
    const fe = await ok(await fundExpense({ amount: 400_000 }));
    const stay = await ok(await patch(`${P}/expenses/${fe.body.id}`, "act", { title: "renamed" }));
    expect(stay.body.fromGroupFund).toBe(true);
    const ne = await ok(await normalExpense({ payerId: B, amount: 100_000 }));
    const same = await ok(await patch(`${P}/expenses/${ne.body.id}`, "act", { fromGroupFund: false }));
    expect(same.body.payerId).toBe(B);
    expect(same.body).not.toHaveProperty("fromGroupFund");
  });

  it("fromGroupFund: true with no Group Fund → 400 group_fund_not_found", async () => {
    const res = await fundExpense();
    expect(res.status).toBe(400);
    expect(code(res)).toBe("group_fund_not_found");
  });

  it("Expense rights are unchanged: an editor can pay from the Group Fund; only the creator (or owner) can edit it", async () => {
    await fund();
    const e = await ok(await fundExpense({}, "mint"));
    expectError(await patch(`${P}/expenses/${e.body.id}`, "beam", { title: "x" }), 403);
    expectError(await del(`${P}/expenses/${e.body.id}`, "beam"), 403);
    expect((await patch(`${P}/expenses/${e.body.id}`, "mint", { title: "x" })).status).toBe(200);
    expect((await del(`${P}/expenses/${e.body.id}`, "act")).status).toBe(204); // owner
  });

  it("Expense JSON: fromGroupFund appears in the list (A11) for a Fund Expense only", async () => {
    await fund();
    const fe = await ok(await fundExpense());
    const ne = await ok(await normalExpense({ payerId: B }));
    const list = (await get(`${P}/expenses`, "act")).body as { id: string; fromGroupFund?: boolean }[];
    expect(list.find((x) => x.id === fe.body.id)?.fromGroupFund).toBe(true);
    expect(list.find((x) => x.id === ne.body.id)).not.toHaveProperty("fromGroupFund");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.6 closed Group Fund", () => {
  async function closedWithExpense() {
    await fund();
    const e = await ok(await fundExpense({ amount: 1_000_000 }));
    const c = (await view()).contributions[0].id as string;
    await ok(await close());
    return { e, c };
  }

  it("a new Fund Expense → 409 group_fund_closed", async () => {
    await closedWithExpense();
    const res = await fundExpense();
    expect(res.status).toBe(409);
    expect(code(res)).toBe("group_fund_closed");
  });

  it("moving a normal Expense onto it → 409 group_fund_closed, Expense unchanged", async () => {
    await closedWithExpense();
    const ne = await ok(await normalExpense({ payerId: B, amount: 40_000 }));
    const res = await patch(`${P}/expenses/${ne.body.id}`, "act", { fromGroupFund: true });
    expect(res.status).toBe(409);
    expect(code(res)).toBe("group_fund_closed");
    const list = (await get(`${P}/expenses`, "act")).body as { id: string; payerId: string; fromGroupFund?: boolean }[];
    expect(list.find((x) => x.id === ne.body.id)).toMatchObject({ payerId: B });
  });

  it("add a contribution → 409 group_fund_closed; delete a contribution → 409 group_fund_closed; nothing changes", async () => {
    const { c } = await closedWithExpense();
    const before = await view();
    const add = await contribute(B, 1000);
    expect(add.status).toBe(409);
    expect(code(add)).toBe("group_fund_closed");
    const rm = await del(`${F}/contributions/${c}`, "act");
    expect(rm.status).toBe(409);
    expect(code(rm)).toBe("group_fund_closed");
    expect(await view()).toEqual(before);
  });

  it("existing Fund Expense can be edited and recomputes: ฿10,000 → ฿13,200 turns the leftover into a shortfall", async () => {
    const { e } = await closedWithExpense();
    expect(await outstanding()).toEqual({ [A]: -150_000, [B]: 50_000, [C]: 50_000, [D]: 50_000 });
    const res = await patch(`${P}/expenses/${e.body.id}`, "act", { amount: 1_320_000 });
    expect(res.status).toBe(200);
    expect(res.body.fromGroupFund).toBe(true);
    expect(await outstanding()).toEqual({ [A]: 90_000, [B]: -30_000, [C]: -30_000, [D]: -30_000 });
    expect((await view()).status).toBe("closed");
  });

  it("existing Fund Expense can be deleted and recomputes: the whole ฿12,000 is left", async () => {
    const { e } = await closedWithExpense();
    expect((await del(`${P}/expenses/${e.body.id}`, "act")).status).toBe(204);
    // position = +฿3,000 each, A effect = 300,000 − 1,200,000 = −900,000
    expect(await outstanding()).toEqual({ [A]: -900_000, [B]: 300_000, [C]: 300_000, [D]: 300_000 });
    expect(await view()).toMatchObject({ spent: 0, balance: 1_200_000 });
  });

  it("B53 close twice → 409 group_fund_closed; B54 reopen when open → 409 group_fund_open", async () => {
    await fund();
    const openReopen = await reopen();
    expect(openReopen.status).toBe(409);
    expect(code(openReopen)).toBe("group_fund_open");
    await ok(await close());
    const again = await close();
    expect(again.status).toBe(409);
    expect(code(again)).toBe("group_fund_closed");
  });

  it("on a closed Group Fund an Expense already on it can be saved with fromGroupFund: true and stays on it", async () => {
    const { e } = await closedWithExpense();
    const res = await patch(`${P}/expenses/${e.body.id}`, "act", { fromGroupFund: true, title: "same" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.fromGroupFund).toBe(true);
  });

  it("an Expense can be taken off a closed Group Fund (real payer given): both sides recompute", async () => {
    const { e } = await closedWithExpense();
    const res = await patch(`${P}/expenses/${e.body.id}`, "act", { fromGroupFund: false, payerId: B });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // ฿12,000 left in the fund (A effect −900,000, others +300,000); B paid ฿10,000 split 4: B +750,000, others −250,000
    expect(await outstanding()).toEqual({ [A]: -900_000 - 250_000, [B]: 300_000 + 750_000, [C]: 300_000 - 250_000, [D]: 300_000 - 250_000 });
  });

  it("after reopening, new Fund Expenses and contributions work again", async () => {
    await closedWithExpense();
    await ok(await reopen());
    await ok(await fundExpense({ amount: 40_000 }));
    await ok(await contribute(B, 1000));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.7 overspending", () => {
  it("a Fund Expense bigger than the fund is accepted; balance is negative; the Holder advanced it", async () => {
    await ok(await create());
    await ok(await contribute(B, 100_000));
    const res = await fundExpense({ amount: 400_000 });
    expect(res.status).toBe(201);
    const v = await view();
    expect(v).toMatchObject({ contributed: 100_000, spent: 400_000, balance: -300_000 });
    // positions: A −100,000, B 100,000−100,000=0, C −100,000, D −100,000 ; A effect = −100,000 + 300,000 = +200,000
    expect(eff(v)).toMatchObject({ [A]: 200_000, [B]: 0, [C]: -100_000, [D]: -100_000 });
    await ok(await close());
    expect(await outstanding()).toEqual({ [A]: 200_000, [B]: 0, [C]: -100_000, [D]: -100_000 });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.8 validation → 400", () => {
  const bad: [string, unknown][] = [
    ["amount 0", 0],
    ["amount negative", -100],
    ["amount decimal", 100.5],
    ["amount a string", "300"],
    ["amount null", null],
    ["amount over ฿20,000,000", 2_000_000_001],
  ];
  for (const [name, amount] of bad) {
    it(`B51 contribution: ${name} → 400`, async () => {
      await ok(await create());
      expectError(await post(`${F}/contributions`, "act", { memberId: A, amount }), 400);
      expect((await view()).contributions).toEqual([]);
    });
  }

  it("B51: ฿20,000,000 exactly is accepted", async () => {
    await ok(await create());
    expect((await contribute(A, 2_000_000_000)).status).toBe(201);
  });

  it("B51: missing amount / missing memberId / unknown key / note over 200 chars / note not a string → 400", async () => {
    await ok(await create());
    expectError(await post(`${F}/contributions`, "act", { memberId: A }), 400);
    expectError(await post(`${F}/contributions`, "act", { amount: 100 }), 400);
    expectError(await post(`${F}/contributions`, "act", { memberId: A, amount: 100, recordedBy: B }), 400);
    expectError(await post(`${F}/contributions`, "act", { memberId: A, amount: 100, note: "x".repeat(201) }), 400);
    expectError(await post(`${F}/contributions`, "act", { memberId: A, amount: 100, note: 5 }), 400);
    expect((await contribute(A, 100, "act", { note: "x".repeat(200) })).status).toBe(201);
  });

  it("B51: a Member of another trip, a pending Member, a removed Member and an unknown id → 400 unknown_member", async () => {
    await ok(await create());
    await setMember(C, { status: "pending" });
    await setMember(D, { status: "removed" });
    for (const memberId of [mid(TOKYO, "mint"), C, D, "nobody"]) {
      const res = await contribute(memberId);
      expect(res.status, memberId).toBe(400);
      expect(code(res), memberId).toBe("unknown_member");
    }
    expect((await view()).contributions).toEqual([]);
  });

  it("B51: an Unclaimed Member (not a User) can contribute", async () => {
    await ok(await create());
    expect((await contribute(U)).status).toBe(201);
  });

  it("B48: unknown keys, missing holderId, targetPerMember null / 0 / negative / decimal / string → 400", async () => {
    for (const body of [
      { holderId: A, createdBy: B },
      {},
      { holderId: A, targetPerMember: null },
      { holderId: A, targetPerMember: 0 },
      { holderId: A, targetPerMember: -5 },
      { holderId: A, targetPerMember: 10.5 },
      { holderId: A, targetPerMember: "300" },
      { holderId: 5 },
    ]) {
      expectError(await post(F, "act", body), 400);
    }
    expect(await view()).toBeNull();
  });

  it("B48: holderId of another trip / pending / removed / unknown → 400 unknown_member", async () => {
    await setMember(C, { status: "pending" });
    await setMember(D, { status: "removed" });
    for (const holderId of [mid(TOKYO, "mint"), C, D, "nobody"]) {
      const res = await create(holderId);
      expect(res.status, holderId).toBe(400);
      expect(code(res), holderId).toBe("unknown_member");
    }
  });

  it("B48: an Unclaimed Member and a viewer may be the Holder", async () => {
    expect((await create(U)).status).toBe(201);
    await ok(await del(F, "act"));
    expect((await create(D)).status).toBe(201);
  });

  it("B49: unknown key, holderId unknown/other trip/pending, bad target → 400; empty body is a no-op (not an error)", async () => {
    await ok(await create(A, "act", { targetPerMember: 100_000 }));
    expectError(await patch(F, "act", { status: "closed" }), 400);
    expectError(await patch(F, "act", { targetPerMember: 0 }), 400);
    expectError(await patch(F, "act", { targetPerMember: 1.5 }), 400);
    expectError(await patch(F, "act", { targetPerMember: "1" }), 400);
    await setMember(C, { status: "pending" });
    for (const holderId of [mid(TOKYO, "mint"), C, "nobody"]) {
      const res = await patch(F, "act", { holderId });
      expect(res.status, holderId).toBe(400);
      expect(code(res), holderId).toBe("unknown_member");
    }
    const noop = await patch(F, "act", {});
    expect(noop.status).toBe(200);
    expect(noop.body.targetPerMember).toBe(100_000);
  });

  it("B49: changing the Holder once there is a contribution or a Fund Expense → 409 group_fund_in_use; sending the current Holder is fine", async () => {
    await ok(await create());
    await ok(await contribute(B, 1000));
    const res = await patch(F, "act", { holderId: B });
    expect(res.status).toBe(409);
    expect(code(res)).toBe("group_fund_in_use");
    expect((await patch(F, "act", { holderId: A, targetPerMember: 5000 })).status).toBe(200);
    // Fund Expense only (no contribution)
    await ok(await del(`${F}/contributions/${(await view()).contributions[0].id}`, "act"));
    await ok(await fundExpense());
    expect(code(await patch(F, "act", { holderId: B }))).toBe("group_fund_in_use");
  });

  it("B50: delete with a contribution or with a Fund Expense → 409 group_fund_in_use; unused → 204", async () => {
    await ok(await create());
    await ok(await contribute(B, 1000));
    expect(code(await del(F, "act"))).toBe("group_fund_in_use");
    await ok(await del(`${F}/contributions/${(await view()).contributions[0].id}`, "act"));
    const e = await ok(await fundExpense());
    expect(code(await del(F, "act"))).toBe("group_fund_in_use");
    await ok(await del(`${P}/expenses/${e.body.id}`, "act"));
    expect((await del(F, "act")).status).toBe(204);
  });

  it("B51: the 501st contribution → 409 contribution_limit", async () => {
    await ok(await create());
    const base = (await collections.groupFunds().findOne({ tripId: TRIP }))!;
    const contributions = Array.from({ length: 500 }, (_, i) => ({ _id: `c${i}`, memberId: A, amount: 1, recordedBy: A, createdAt: new Date() }));
    await collections.groupFunds().updateOne({ _id: base._id }, { $set: { contributions } });
    const res = await contribute(A, 1);
    expect(res.status).toBe(409);
    expect(code(res)).toBe("contribution_limit");
  });

  it("B52: unknown contribution id → 404 contribution_not_found; B48 twice → 409 group_fund_exists", async () => {
    await ok(await create());
    const res = await del(`${F}/contributions/nope`, "act");
    expect(res.status).toBe(404);
    expect(code(res)).toBe("contribution_not_found");
    const dup = await create(B);
    expect(dup.status).toBe(409);
    expect(code(dup)).toBe("group_fund_exists");
  });

  it("B29: fromGroupFund not a boolean → 400; B30 same", async () => {
    await fund();
    expectError(await fundExpense({ fromGroupFund: "yes" }), 400);
    const e = await ok(await fundExpense());
    expectError(await patch(`${P}/expenses/${e.body.id}`, "act", { fromGroupFund: "no" }), 400);
  });

  it("every error has { error: { code, message } } with a Thai message", async () => {
    await ok(await create());
    for (const res of [await create(B), await contribute("nobody"), await del(`${F}/contributions/nope`, "act"), await reopen(), await contribute(A, 0), await contribute(A, 100, "ploy")]) {
      expectError(res, [400, 403, 404, 409]);
    }
  });

  it("B51 error order: an unknown Member on a closed Group Fund answers 400 (API.md lists unknown_member before closed)", async () => {
    await fund();
    await ok(await close());
    expect(code(await contribute("nobody"))).toBe("unknown_member");
  });

  it("failed writes add no Activity", async () => {
    await ok(await create());
    const n0 = await collections.activities().countDocuments({ tripId: TRIP });
    await contribute("nobody");
    await contribute(A, 0);
    await create(B);
    await reopen();
    await contribute(A, 100, "ploy");
    expect(await collections.activities().countDocuments({ tripId: TRIP })).toBe(n0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.9 races", () => {
  it("two creates at once → exactly one 201 and one 409 group_fund_exists (5 rounds)", async () => {
    for (let i = 0; i < 5; i++) {
      const res = await Promise.all([create(A, "act"), create(B, "mint"), create(C, "beam")]);
      expect(res.map((r) => r.status).sort(), JSON.stringify(res.map((r) => r.body))).toEqual([201, 409, 409]);
      for (const r of res.filter((r) => r.status === 409)) expect(code(r)).toBe("group_fund_exists");
      expect(await collections.groupFunds().countDocuments({ tripId: TRIP })).toBe(1);
      await ok(await del(F, "act"));
    }
  });

  it("two closes at once → one 200, one 409 (5 rounds)", async () => {
    await fund();
    for (let i = 0; i < 5; i++) {
      const res = await Promise.all([close("act"), close("act"), close("act")]);
      expect(res.map((r) => r.status).sort()).toEqual([200, 409, 409]);
      await ok(await reopen());
    }
  });

  it("a contribution sent together with close is either counted or refused (409), never lost (15 rounds)", async () => {
    await ok(await create());
    let counted = 0;
    let refused = 0;
    for (let i = 0; i < 15; i++) {
      const before = (await view()).contributed;
      const [c, cl] = await Promise.all([contribute(B, 1000), close()]);
      expect(cl.status).toBe(200);
      const after = (await view()).contributed;
      if (c.status === 201) {
        counted++;
        expect(after, "201 but not in the Group Fund").toBe(before + 1000);
      } else {
        refused++;
        expect(c.status).toBe(409);
        expect(code(c)).toBe("group_fund_closed");
        expect(after, "409 but counted").toBe(before);
      }
      await ok(await reopen());
    }
    expect(counted + refused).toBe(15);
  });

  it("two contributions at once are both kept (no lost update)", async () => {
    await ok(await create());
    const res = await Promise.all([contribute(A, 1000), contribute(B, 2000), contribute(C, 3000), contribute(D, 4000)]);
    expect(res.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(await view()).toMatchObject({ contributed: 10_000 });
    expect((await view()).contributions).toHaveLength(4);
  });

  it("deleting the same contribution twice at once → one 200, one 404", async () => {
    await fund();
    const id = (await view()).contributions[0].id;
    const res = await Promise.all([del(`${F}/contributions/${id}`, "act"), del(`${F}/contributions/${id}`, "act")]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 404]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.10 reopen", () => {
  async function leftover() {
    await fund();
    await ok(await fundExpense({ amount: 1_000_000 }));
    await ok(await close());
  }

  it("works before any new Settlement; Outstanding goes back to 0", async () => {
    await leftover();
    expect((await view()).canReopen).toBe(true);
    const res = await reopen();
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("open");
    expect(await outstanding()).toEqual(zero);
  });

  it("refused once a Settlement is reported after closing (sent) → 409 settled_after_close; canReopen false", async () => {
    await leftover();
    await ok(await post(`${P}/settlements`, "act", { toId: B }));
    expect((await view()).canReopen).toBe(false);
    const res = await reopen();
    expect(res.status).toBe(409);
    expect(code(res)).toBe("settled_after_close");
  });

  it("refused when that Settlement is confirmed too", async () => {
    await leftover();
    const s = await ok(await post(`${P}/settlements`, "act", { toId: B }));
    await ok(await post(`${P}/settlements/${s.body.id}/confirm`, "mint"));
    expect(code(await reopen())).toBe("settled_after_close");
    expect((await view()).canReopen).toBe(false);
  });

  it("a Settlement made before closing does not block reopening", async () => {
    await fund();
    await ok(await normalExpense({ payerId: B, amount: 40_000 }, "mint")); // B +300, others −100
    await ok(await post(`${P}/settlements`, "ploy", { toId: B })); // D pays B before closing
    await ok(await close());
    expect((await view()).canReopen).toBe(true);
    expect((await reopen()).status).toBe(200);
  });

  it("closing again after a reopen gives a new closedAt, so an older Settlement does not count", async () => {
    await leftover();
    await ok(await reopen());
    await ok(await close());
    expect((await view()).canReopen).toBe(true);
  });

  it("Holder removed → 409 group_fund_holder_removed; a pending Holder is fine; canReopen follows", async () => {
    await fund(B); // Holder B
    await ok(await close());
    await setMember(B, { status: "pending" });
    expect((await view()).canReopen).toBe(true);
    await setMember(B, { status: "removed" });
    expect((await view()).canReopen).toBe(false);
    const res = await reopen("act");
    expect(res.status).toBe(409);
    expect(code(res)).toBe("group_fund_holder_removed");
    await setMember(B, { status: "pending" });
    expect((await reopen("act")).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.11 settling after closing", () => {
  type T = { from: { id: string }; to: { id: string }; amount: number; settlement: { status: string } | null };
  const transfers = async () => (await get(`${P}/balances`, "act")).body.transfers as T[];
  const users: Record<string, string> = { [A]: "act", [B]: "mint", [C]: "beam", [D]: "ploy" };

  async function settleAll(expectedCount: number) {
    let n = 0;
    for (let guard = 0; guard < 10; guard++) {
      const open = await transfers();
      if (open.length === 0) break;
      const t = open[0]!;
      const sent = await post(`${P}/settlements`, users[t.from.id]!, { toId: t.to.id });
      expect(sent.status, JSON.stringify(sent.body)).toBe(201);
      expect(sent.body.amount).toBe(t.amount);
      await outstanding();
      await ok(await post(`${P}/settlements/${sent.body.id}/confirm`, users[t.to.id]!));
      await outstanding();
      n++;
    }
    expect(n).toBe(expectedCount);
    expect(await outstanding()).toEqual(zero);
    expect(await transfers()).toEqual([]);
  }

  it("Leftover: A returns ฿500 to each of B, C, D (3 transfers) until everyone is at 0", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_000_000 }));
    await ok(await close());
    const open = await transfers();
    expect(open.map((t) => [t.from.id, t.to.id, t.amount]).sort()).toEqual([[A, B, 50_000], [A, C, 50_000], [A, D, 50_000]].sort());
    await settleAll(3);
  });

  it("Short: B, C, D each send ฿300 to A (the viewer Ploy reports as the payer), until everyone is at 0", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_320_000 }));
    await ok(await close());
    const open = await transfers();
    expect(open.map((t) => [t.from.id, t.to.id, t.amount]).sort()).toEqual([[B, A, 30_000], [C, A, 30_000], [D, A, 30_000]].sort());
    await settleAll(3);
  });

  it("closed fund + a normal Expense (5.3 / 5.4): settle to 0", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_000_000 }));
    await ok(await normalExpense({ payerId: B, amount: 40_000 }, "mint"));
    await ok(await close());
    expect(await outstanding()).toEqual({ [A]: -160_000, [B]: 80_000, [C]: 40_000, [D]: 40_000 });
    await settleAll(3);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.12 removing a Member (B6) with a Group Fund", () => {
  const remove = (memberId: string, user = "act") => del(`${P}/members/${memberId}`, user);

  it("the Holder while the fund is open → 409 group_fund_holder", async () => {
    await fund(B);
    const res = await remove(B);
    expect(res.status).toBe(409);
    expect(code(res)).toBe("group_fund_holder");
  });

  it("position ≠ 0 while open → 409 group_fund_not_settled (contributed ฿3,000 and nothing spent)", async () => {
    await fund();
    const res = await remove(C);
    expect(res.status).toBe(409);
    expect(code(res)).toBe("group_fund_not_settled");
    expect(await collections.members().countDocuments({ _id: C })).toBe(1);
  });

  it("position ≠ 0 from a Fund Expense Share only (never contributed) → 409 group_fund_not_settled", async () => {
    await ok(await create());
    await ok(await contribute(A, 1_000_000));
    await ok(await fundExpense({ amount: 400_000 }));
    expect(code(await remove(C))).toBe("group_fund_not_settled");
  });

  it("position 0 with a past contribution → soft-removed (still in the DB, status removed)", async () => {
    await ok(await create());
    await ok(await contribute(C, 250_000));
    await ok(await fundExpense({ amount: 1_000_000 })); // 250,000 each → C: 250,000 − 250,000 = 0
    const res = await remove(C);
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await collections.members().findOne({ _id: C })).toMatchObject({ status: "removed" });
    // the figures stay in the Group Fund: Σ rows.contributed = contributed, Σ rows.share = spent, effects sum to 0
    const v = await view();
    expect(v.rows.reduce((a: number, r: { contributed: number }) => a + r.contributed, 0)).toBe(v.contributed);
    expect(v.rows.reduce((a: number, r: { share: number }) => a + r.share, 0)).toBe(v.spent);
    expect(v.rows.reduce((a: number, r: { settlementEffect: number }) => a + r.settlementEffect, 0)).toBe(0);
  });

  it("B52: deleting a contribution of a removed Member → 409 member_removed", async () => {
    await ok(await create());
    const c = await ok(await contribute(C, 250_000));
    await ok(await fundExpense({ amount: 1_000_000 }));
    await ok(await remove(C));
    const res = await del(`${F}/contributions/${c.body.contributions[0].id}`, "act");
    expect(res.status).toBe(409);
    expect(code(res)).toBe("member_removed");
  });

  it("a Member who was never involved is hard-deleted (the Unclaimed Member Una)", async () => {
    await fund();
    const res = await remove(U);
    expect(res.status).toBe(204);
    expect(await collections.members().countDocuments({ _id: U })).toBe(0);
  });

  it("after the fund is closed, a Member with a non-zero Outstanding still cannot be removed → 409 outstanding_not_zero", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_000_000 }));
    await ok(await close());
    const res = await remove(B); // +฿500 outstanding
    expect(res.status).toBe(409);
    expect(code(res)).toBe("outstanding_not_zero");
  });

  it("closed fund: after the Member is settled to 0, removal is allowed (Holder no longer blocks)", async () => {
    await fund(B);
    await ok(await fundExpense({ amount: 1_200_000 })); // spent everything: all positions 0
    await ok(await close());
    expect(await outstanding()).toEqual(zero);
    expect((await remove(B)).status).toBe(204);
    expect(await collections.members().findOne({ _id: B })).toMatchObject({ status: "removed" });
  });

  it("B6 with an Expense paid from the Group Fund: the Holder is not treated as having paid the whole amount", async () => {
    // A is the Holder of an open fund, spent ฿4,000 split by 4; if the Holder were credited the full amount
    // C (never contributed) would not be blocked by position but A's Net Balance would be wrong.
    await ok(await create());
    await ok(await contribute(A, 1_000_000));
    await ok(await fundExpense({ amount: 400_000 }));
    expect((await get(`${P}/balances`, "act")).body.rows.find((r: { member: { id: string } }) => r.member.id === A).net).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.13 Claim keeps contributions; deleting the trip removes the Group Fund", () => {
  it("Claiming an Unclaimed Member keeps their contribution and their row", async () => {
    await ok(await create());
    await ok(await contribute(U, 300_000));
    const inv = await ok(await request(app()).put(`${P}/invite`).set(as("act")).send({ expiresIn: "7d", requireApproval: false }));
    const claim = await request(app()).post(`/api/join/${inv.body.token}`).set(as("n")).send({ claimMemberId: U });
    expect(claim.status, JSON.stringify(claim.body)).toBe(200);
    const v = (await get(F, "n")).body;
    expect(v.contributions).toHaveLength(1);
    expect(v.contributions[0]).toMatchObject({ memberId: U, amount: 300_000 });
    expect(v.rows.find((r: { memberId: string }) => r.memberId === U)).toMatchObject({ contributed: 300_000, position: 300_000 });
  });

  it("An Unclaimed Holder who is Claimed becomes manageable by that User", async () => {
    await ok(await create(U));
    expectError(await contribute(A, 100, "n"), 404); // not in the trip yet
    const inv = await ok(await request(app()).put(`${P}/invite`).set(as("act")).send({ expiresIn: "7d", requireApproval: false }));
    await ok(await request(app()).post(`/api/join/${inv.body.token}`).set(as("n")).send({ claimMemberId: U }));
    expect((await get(F, "n")).body.holderId).toBe(U);
    expect((await contribute(A, 100, "n")).status).toBe(201);
  });

  it("an open Group Fund with a Fund Expense stays consistent after the Claim (Outstanding sums to 0)", async () => {
    await ok(await create(U));
    await ok(await contribute(U, 300_000));
    await ok(await fundExpense({ amount: 400_000, shares: [A, B, U].map((memberId) => ({ memberId })) }));
    const inv = await ok(await request(app()).put(`${P}/invite`).set(as("act")).send({ expiresIn: "7d", requireApproval: false }));
    await ok(await request(app()).post(`/api/join/${inv.body.token}`).set(as("n")).send({ claimMemberId: U }));
    await ok(await close("n"));
    const rows = (await get(`${P}/balances`, "act")).body.rows as { outstanding: number }[];
    expect(rows.reduce((a, r) => a + r.outstanding, 0)).toBe(0);
  });

  it("join preview (B9) for an Unclaimed Holder counts only Fund Expenses they share, at their Share (nobody 'paid' a Fund Expense)", async () => {
    await ok(await create(U));
    await ok(await contribute(A, 1_000_000));
    await ok(await fundExpense({ amount: 200_000, shares: [A, B].map((memberId) => ({ memberId })) })); // U not a sharer
    const inv = await ok(await request(app()).put(`${P}/invite`).set(as("act")).send({ expiresIn: "7d", requireApproval: false }));
    const preview = async () => (await request(app()).get(`/api/join/${inv.body.token}`)).body.members.find((x: { member: { id: string } }) => x.member.id === U);
    expect(await preview()).toMatchObject({ expenseCount: 0, total: 0 });
    await ok(await fundExpense({ amount: 300_000, shares: [A, U].map((memberId) => ({ memberId })) })); // U Share 150,000
    expect(await preview()).toMatchObject({ expenseCount: 1, total: 150_000 });
  });

  it("DELETE trip → no groupFunds document; another trip's Group Fund is untouched", async () => {
    await fund();
    await ok(await post(`/api/trips/${TOKYO}/group-fund`, "act", { holderId: mid(TOKYO, "act") }));
    expect(await collections.groupFunds().countDocuments({ tripId: TRIP })).toBe(1);
    expect((await del(P, "act")).status).toBe(204);
    expect(await collections.groupFunds().countDocuments({ tripId: TRIP })).toBe(0);
    expect(await collections.groupFunds().countDocuments({ tripId: TOKYO })).toBe(1);
    expect(await collections.groupFunds().countDocuments({})).toBe(1);
  });

  it("a trip can have a new Group Fund after the old one was deleted (unique index per trip does not leak)", async () => {
    await ok(await create());
    await ok(await del(F, "act"));
    expect((await create()).status).toBe(201);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.14 privacy between trips", () => {
  const TOKYO_F = `/api/trips/${TOKYO}/group-fund`;

  it("a contribution id of another trip cannot be deleted through this trip, and is not touched", async () => {
    await ok(await create());
    const other = await ok(await post(TOKYO_F, "act", { holderId: mid(TOKYO, "act") }));
    expect(other.status).toBe(201);
    const c = await ok(await post(`${TOKYO_F}/contributions`, "act", { memberId: mid(TOKYO, "mint"), amount: 123_400 }));
    const otherId = c.body.contributions[0].id as string;
    const res = await del(`${F}/contributions/${otherId}`, "act");
    expect(res.status).toBe(404);
    expect(code(res)).toBe("contribution_not_found");
    expect((await get(TOKYO_F, "act")).body.contributions).toHaveLength(1);
  });

  it("a User who is only in another trip gets 404 for this trip's Group Fund on every route", async () => {
    await ok(await create());
    await addN("viewer"); // n joins Tokyo only
    expect((await get(TOKYO_F, "n")).status).toBe(200);
    expectError(await get(F, "n"), 404);
    expectError(await contribute(A, 100, "n"), 404);
    expectError(await close("n"), 404);
    expectError(await del(F, "n"), 404);
  });

  it("Group Fund data is never in another trip's A18, balances, summary or Expenses", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_000_000 }));
    await ok(await close());
    const tokyoBefore = (await get(`/api/trips/${TOKYO}/balances`, "act")).body;
    // Tokyo seed (API.md A14): outstanding Act +10,950 · Mint 0 · Beam −5,800 · Ploy −5,150 (baht)
    expect(byMember(tokyoBefore.rows)).toEqual({ [mid(TOKYO, "act")]: 1_095_000, [mid(TOKYO, "mint")]: 0, [mid(TOKYO, "beam")]: -580_000, [mid(TOKYO, "ploy")]: -515_000 });
    expect((await get(TOKYO_F, "act")).body).toBeNull();
  });

  it("fromGroupFund: true in a trip with no Group Fund of its own is refused even if another trip has one", async () => {
    await fund();
    const res = await post(`/api/trips/${TOKYO}/expenses`, "act", {
      title: "x", category: "food", payerId: mid(TOKYO, "act"), fromGroupFund: true, method: "cash", splitMode: "equal", date: "2026-12-12",
      amount: 10_000, shares: [{ memberId: mid(TOKYO, "act") }, { memberId: mid(TOKYO, "mint") }],
    });
    expect(res.status).toBe(400);
    expect(code(res)).toBe("group_fund_not_found");
  });

  it("an Expense of another trip cannot be put on this Group Fund through PATCH", async () => {
    await fund();
    const tokyoExpense = ((await get(`/api/trips/${TOKYO}/expenses`, "act")).body as { id: string }[])[0]!;
    const res = await patch(`${P}/expenses/${tokyoExpense.id}`, "act", { fromGroupFund: true });
    expect(res.status).toBe(404);
    expect((await view()).spent).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("3.15 contributions are not spending", () => {
  const adminApp = () => createApp({ ...testConfig, ADMIN_USER_IDS: ["act"] });
  type Summary = { total: number; byCategory: unknown; rows: unknown };
  const summary = async () => (await get(`${P}/summary`, "act")).body as Summary;
  const adminSpent = async () => {
    const res = await request(adminApp()).get("/api/admin/trips?q=Group%20Fund%20QA").set(as("act"));
    return (res.body.items as { id: string; spent: number }[]).find((t) => t.id === TRIP)?.spent;
  };

  it("contributions leave the trip total, byCategory and admin spent unchanged; a Fund Expense counts like any Expense", async () => {
    await ok(await create());
    const s0 = await summary();
    const a0 = await adminSpent();
    expect(s0.total).toBe(0);
    await ok(await contribute(A, 500_000));
    await ok(await contribute(B, 700_000));
    expect(await summary()).toEqual(s0);
    expect(await adminSpent()).toEqual(a0);
    await ok(await fundExpense({ amount: 400_000, category: "food" }));
    const s1 = await summary();
    expect(s1.total).toBe(400_000);
    expect(JSON.stringify(s1.byCategory)).toContain("400000");
    const a1 = await adminSpent();
    expect(a1).toBe(400_000);
    // deleting a contribution changes none of them
    await ok(await del(`${F}/contributions/${(await view()).contributions[0].id}`, "act"));
    expect((await summary()).total).toBe(400_000);
    expect(await adminSpent()).toBe(400_000);
  });

  it("closing and reopening change neither the total nor the admin figure", async () => {
    await fund();
    await ok(await fundExpense({ amount: 1_000_000 }));
    const s0 = await summary();
    const a0 = await adminSpent();
    await ok(await close());
    const s1 = await summary();
    expect([s1.total, s1.byCategory]).toEqual([s0.total, s0.byCategory]);
    expect(await adminSpent()).toEqual(a0);
    await ok(await reopen());
    expect(await summary()).toEqual(s0);
  });

  it("the trip list A2 does not count contributions in a spent/total figure", async () => {
    await ok(await create());
    const before = (await get("/api/trips", "act")).body.find((r: { trip: { id: string } }) => r.trip.id === TRIP);
    await ok(await contribute(A, 500_000));
    const after = (await get("/api/trips", "act")).body.find((r: { trip: { id: string } }) => r.trip.id === TRIP);
    expect(after).toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("Activity (API.md Group Fund)", () => {
  const feed = async () => (await get(`${P}/activity?type=settlement`, "act")).body as { text: string; type: string; refId: string | null }[];
  const count = () => collections.activities().countDocuments({ tripId: TRIP });

  it("create, contribution added / deleted, close, reopen and delete each add one Activity (type settlement, refId null)", async () => {
    let n = await count();
    const step = async (label: string, fn: () => Promise<unknown>) => {
      await fn();
      const now = await count();
      expect(now, label).toBe(n + 1);
      n = now;
    };
    await step("create", () => create());
    let id = "";
    await step("contribution", async () => {
      id = (await contribute(B, 300_000)).body.contributions[0].id;
    });
    await step("delete contribution", () => del(`${F}/contributions/${id}`, "act"));
    await step("close", () => close());
    await step("reopen", () => reopen());
    await step("delete", () => del(F, "act"));
    for (const a of await collections.activities().find({ tripId: TRIP }).toArray()) {
      expect(a.refId ?? null).toBeNull();
    }
  });

  it("the contribution Activity text names the Member and the baht amount (e.g. รับเงินเข้ากองกลางจาก Mint ฿3,000)", async () => {
    await ok(await create());
    await ok(await contribute(B, 300_000));
    const texts = (await feed()).map((a) => a.text);
    expect(texts.some((t) => t.includes("Mint") && t.includes("3,000") && t.includes("กองกลาง"))).toBe(true);
  });

  it("a Fund Expense keeps type 'expense' and mentions จากกองกลาง", async () => {
    await fund();
    await ok(await fundExpense());
    const all = (await get(`${P}/activity`, "act")).body as { text: string; type: string }[];
    const e = all.find((a) => a.type === "expense" && a.text.includes("จากกองกลาง"));
    expect(e, JSON.stringify(all.slice(0, 3))).toBeDefined();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("dev reset", () => {
  // GF-BUG-1: seed() ("wipes every seeded collection") leaves `groupFunds` alone, so after a reseed a Group Fund of a
  // previous run is attached to the fresh seed trip and changes its balances.
  it("reseeding the database leaves no Group Fund behind", async () => {
    await ok(await post(`/api/trips/${TOKYO}/group-fund`, "act", { holderId: mid(TOKYO, "act") }));
    await ok(await post(`/api/trips/${TOKYO}/group-fund/contributions`, "act", { memberId: mid(TOKYO, "act"), amount: 100_000 }));
    await db.reseed();
    expect(await collections.groupFunds().countDocuments({})).toBe(0);
  });
});

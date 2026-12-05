/** APP-29: an old Expense may not change the figures of a removed Member (B30 / B31, 409 member_removed). */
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

/** Trip "kt": act owner (A), mint editor (B), beam editor (C), ploy viewer (D). */
beforeEach(async () => {
  await db.reseed();
  for (const name of ["members", "trips", "expenses", "settlements", "groupFunds", "activities"] as const) {
    await db.db().collection(name).deleteMany(name === "trips" ? { _id: TRIP as never } : { tripId: TRIP });
  }
  const now = new Date();
  await collections.trips().insertOne({
    _id: TRIP, name: "Removed Member trip", destination: "x", startDate: "2026-12-12", endDate: "2026-12-15", budget: null, baseCurrency: "THB", cover: "ink", createdBy: A, createdAt: now, updatedAt: now,
  });
  const member = (userId: string, id: string, role: "owner" | "editor" | "viewer", name: string) => ({
    _id: id, tripId: TRIP, userId, displayName: name, role, status: "active" as const, color: "teal" as const, createdAt: now,
  });
  await collections.members().insertMany([member("act", A, "owner", "Act"), member("mint", B, "editor", "Mint"), member("beam", C, "editor", "Beam"), member("ploy", D, "viewer", "Ploy")]);
});

const post = (path: string, user: string, body?: object) => request(app()).post(path).set(as(user)).send(body ?? {});
const patch = (id: string, body: object, user = "act") => request(app()).patch(`${T}/expenses/${id}`).set(as(user)).send(body);
const del = (id: string, user = "act") => request(app()).delete(`${T}/expenses/${id}`).set(as(user));
const form = (body: object) => ({
  title: "dinner", category: "food", payerId: A, method: "cash", splitMode: "equal", date: "2026-12-12", amount: 40_000,
  shares: [A, B, C, D].map((memberId) => ({ memberId })), ...body,
});
const make = async (body: object, user = "act") => {
  const res = await post(`${T}/expenses`, user, form(body));
  expect(res.status).toBe(201);
  return res.body as { id: string; shares: { memberId: string; amount?: number; weight?: number }[]; payerId: string };
};
const remove = (id: string) => collections.members().updateOne({ _id: id }, { $set: { status: "removed" } });
const refused = (res: request.Response) => {
  expect([res.status, res.body.error?.code]).toEqual([409, "member_removed"]);
  expect(res.body.error.message).toContain("ออกจากทริปแล้ว");
};
const exact = (a: number, b: number, c: number, d: number) => [A, B, C, D].map((memberId, i) => ({ memberId, amount: [a, b, c, d][i] as number }));
const activityCount = () => collections.activities().countDocuments({ tripId: TRIP });

describe("B30 with a removed Member", () => {
  it("equal split, removed sharer: amount change refused (nothing written, no Activity); title-only with the full form body allowed", async () => {
    const e = await make({});
    await remove(C);
    const before = await activityCount();
    refused(await patch(e.id, form({ amount: 80_000 })));
    expect(await activityCount()).toBe(before);
    expect((await collections.expenses().findOne({ _id: e.id }))?.amount).toBe(40_000);
    const title = await patch(e.id, form({ title: "lunch", note: "n" }));
    expect(title.status).toBe(200);
    expect(title.body).toMatchObject({ title: "lunch", amount: 40_000 });
  });

  it("exact split, removed sharer: changing their Share is refused; changing the others while theirs stays is allowed", async () => {
    const e = await make({ splitMode: "amount", shares: exact(10_000, 10_000, 10_000, 10_000) });
    await remove(C);
    refused(await patch(e.id, form({ splitMode: "amount", shares: exact(5_000, 10_000, 15_000, 10_000) })));
    const ok = await patch(e.id, form({ amount: 50_000, splitMode: "amount", shares: exact(20_000, 10_000, 10_000, 10_000) }));
    expect(ok.status).toBe(200);
    expect(ok.body.amount).toBe(50_000);
  });

  it("removed payer: amount or payer change refused, title and category allowed", async () => {
    const e = await make({ payerId: C });
    await remove(C);
    refused(await patch(e.id, form({ payerId: C, amount: 60_000 })));
    refused(await patch(e.id, form({ payerId: A })));
    expect((await patch(e.id, form({ payerId: C, title: "x", category: "other" }))).status).toBe(200);
  });

  it("Fund Expense, open fund, removed Holder: amount refused, title allowed", async () => {
    expect((await post(K, "act", { holderId: C })).status).toBe(201);
    const e = await make({ fromGroupFund: true });
    await remove(C);
    refused(await patch(e.id, { amount: 80_000 }));
    const ok = await patch(e.id, { title: "fund dinner" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ payerId: C, fromGroupFund: true, amount: 40_000 });
  });

  it("Fund Expense, closed fund, removed Holder: amount refused, title allowed; removed sharer: Share change refused", async () => {
    expect((await post(K, "act", { holderId: C })).status).toBe(201);
    const e = await make({ fromGroupFund: true });
    expect((await post(`${K}/close`, "act")).status).toBe(200);
    await remove(C);
    refused(await patch(e.id, { amount: 80_000 }));
    expect((await patch(e.id, { title: "after close" })).status).toBe(200);
  });

  it("Fund Expense, open fund, removed sharer: their Share is protected", async () => {
    expect((await post(K, "act", { holderId: A })).status).toBe(201);
    const e = await make({ fromGroupFund: true });
    await remove(D);
    refused(await patch(e.id, { amount: 80_000 }));
    expect((await patch(e.id, { note: "ok" })).status).toBe(200);
  });

  it("toggling fromGroupFund is refused while a removed Member has a figure, even if their figure would stay the same", async () => {
    expect((await post(K, "act", { holderId: A })).status).toBe(201);
    const plain = await make({});
    const onFund = await make({ fromGroupFund: true });
    await remove(D);
    refused(await patch(plain.id, { fromGroupFund: true }));
    expect((await collections.expenses().findOne({ _id: plain.id }))?.fromGroupFund).toBeUndefined();
    refused(await patch(onFund.id, { fromGroupFund: false, payerId: A }));
  });

  it("repair: a change that brings the removed Member's Outstanding to exactly 0 is allowed; one that does not is refused", async () => {
    // D owes 10,000 only on this Expense (Outstanding -10,000), then leaves.
    const e = await make({ splitMode: "amount", shares: [{ memberId: A, amount: 30_000 }, { memberId: D, amount: 10_000 }] });
    await remove(D);
    refused(await patch(e.id, { splitMode: "amount", shares: [{ memberId: A, amount: 25_000 }, { memberId: D, amount: 15_000 }] }));
    const fixed = await patch(e.id, { splitMode: "amount", shares: [{ memberId: A, amount: 40_000 }] });
    expect(fixed.status).toBe(200);
  });

  it("order: 403 for another editor's Expense and 400 for a bad body come before 409", async () => {
    const e = await make({});
    await remove(C);
    expect((await patch(e.id, { amount: 80_000 }, "beam")).status).toBe(404); // C is removed: not a Member any more
    expect((await patch(e.id, { amount: 80_000 }, "mint")).status).toBe(403);
    const bad = await patch(e.id, { amount: -5 });
    expect(bad.status).toBe(400);
    const mismatch = await patch(e.id, form({ amount: 80_000, splitMode: "amount", shares: exact(1, 1, 1, 1) }));
    expect([mismatch.status, mismatch.body.error.code]).toEqual([400, "invalid_split"]);
  });
});

describe("B31 with a removed Member", () => {
  it("delete refused when a removed Member (sharer or payer) has a figure; nothing deleted, no Activity", async () => {
    const sharer = await make({});
    const payer = await make({ payerId: C });
    await remove(C);
    const before = await activityCount();
    for (const id of [sharer.id, payer.id]) {
      const res = await del(id);
      refused(res);
      expect(res.body.error.message).toContain("ลบ");
      expect(await collections.expenses().findOne({ _id: id })).not.toBeNull();
    }
    expect(await activityCount()).toBe(before);
  });

  it("delete allowed when no removed Member is on it, and when it repairs the removed Member's Outstanding to 0", async () => {
    const without = await make({ shares: [{ memberId: A }, { memberId: B }] });
    const withD = await make({ splitMode: "amount", shares: [{ memberId: A, amount: 30_000 }, { memberId: D, amount: 10_000 }] });
    await remove(D);
    expect((await del(without.id)).status).toBe(204);
    // D now owes 10,000 only on withD: deleting it brings D to 0
    expect((await del(withD.id)).status).toBe(204);
  });
});

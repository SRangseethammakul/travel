/** PATCH of a group Expense keeps `photos` changed concurrently; blank `note` means no note for both kinds. */
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";

// Runs `betweenReadAndWrite` once, inside PATCH after the Expense was read and before it is written.
const hook = vi.hoisted(() => ({ run: null as null | (() => Promise<void>) }));
vi.mock("../models/member.model.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../models/member.model.js")>();
  return {
    ...orig,
    listTripMembers: async (...args: Parameters<typeof orig.listTripMembers>) => {
      const run = hook.run;
      hook.run = null;
      await run?.();
      return orig.listTripMembers(...args);
    },
  };
});

const t = useTestDb();
const app = () => createApp(testConfig);
const T = "tokyo-winter";
const E = "e-ramen";
const photo = (id: string) => ({ _id: id, fileKey: `${T}/expenses/${E}/${id}`, mime: "image/jpeg" as const, size: 1, uploadedBy: `${T}:mint`, createdAt: new Date() });
const patchE = (b: object) => request(app()).patch(`/api/trips/${T}/expenses/${E}`).set(as("mint")).send(b);
const photoIds = async () => ((await collections.expenses().findOne({ _id: E }))?.photos ?? []).map((p) => p._id);

beforeEach(async () => {
  hook.run = null;
  await t.reseed();
});

describe("group Expense PATCH racing with photo changes", () => {
  it("a photo pushed between the read and the write is kept", async () => {
    hook.run = async () => void (await collections.expenses().updateOne({ _id: E }, { $push: { photos: photo("late") } }));
    const res = await patchE({ title: "ใหม่", amount: 100_000, note: "x" });
    expect(res.status).toBe(200);
    expect(await photoIds()).toEqual(["late"]);
    expect(res.body.photos.map((p: { id: string }) => p.id)).toEqual(["late"]);
  });

  it("a photo pulled between the read and the write does not come back", async () => {
    await collections.expenses().updateOne({ _id: E }, { $set: { photos: [photo("gone"), photo("stay")] } });
    hook.run = async () => void (await collections.expenses().updateOne({ _id: E }, { $pull: { photos: { _id: "gone" } } }));
    expect((await patchE({ title: "ใหม่" })).status).toBe(200);
    expect(await photoIds()).toEqual(["stay"]);
  });

  it("amount and Shares change together and absent optional fields are removed", async () => {
    await patchE({ note: "n", cardName: null });
    const res = await patchE({ amount: 100_000, splitMode: "equal", shares: [{ memberId: `${T}:act` }, { memberId: `${T}:mint` }], note: null });
    expect(res.status).toBe(200);
    const doc = await collections.expenses().findOne({ _id: E });
    expect(doc?.amount).toBe(100_000);
    expect(doc?.shares.reduce((s, x) => s + x.amount, 0)).toBe(100_000);
    expect(doc).not.toHaveProperty("note");
    expect(doc).not.toHaveProperty("cardLast4");
  });

  it("$-prefixed text is stored as text", async () => {
    expect((await patchE({ title: "$title", note: "$$ROOT" })).body).toMatchObject({ title: "$title", note: "$$ROOT" });
  });
});

describe("blank note means no note", () => {
  const P = `/api/trips/${T}/personal-expenses`;
  const pBody = { title: "ของฝาก", category: "shopping", amount: 10_000, method: "cash", date: "2026-12-13" };
  const create = (extra: object) => request(app()).post(P).set(as("mint")).send({ ...pBody, ...extra });

  it.each(["", "   ", "\n\t "])("Personal Expense create %j and PATCH %j store no note", async (blank) => {
    expect((await create({ note: blank })).body).not.toHaveProperty("note");
    const id = (await create({ note: "ฝากแม่" })).body.id;
    const res = await request(app()).patch(`${P}/${id}`).set(as("mint")).send({ note: blank });
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("note");
    expect(await collections.personalExpenses().findOne({ _id: id })).not.toHaveProperty("note");
  });

  it.each(["", "   "])("group Expense create %j and PATCH %j store no note", async (blank) => {
    const body = { title: "x", category: "food", payerId: `${T}:mint`, method: "cash", amount: 1000, splitMode: "equal", shares: [{ memberId: `${T}:mint` }], date: "2026-12-12" };
    const made = await request(app()).post(`/api/trips/${T}/expenses`).set(as("mint")).send({ ...body, note: blank });
    expect(made.status).toBe(201);
    expect(made.body).not.toHaveProperty("note");
    await patchE({ note: "มี" });
    expect((await patchE({ note: blank })).body).not.toHaveProperty("note");
    expect(await collections.expenses().findOne({ _id: E })).not.toHaveProperty("note");
  });

  it("a non-blank note is stored untouched, spaces included", async () => {
    expect((await create({ note: "  ฝากแม่ " })).body.note).toBe("  ฝากแม่ ");
    expect((await patchE({ note: " a " })).body.note).toBe(" a ");
  });
});

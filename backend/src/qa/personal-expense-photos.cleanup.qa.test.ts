/**
 * QA: Expense Photos on a Personal Expense, delete and cleanup part (own file: upload limiter is 30 per User per file) (API.md B44–B47, B47a, B47b, "Expense photos"),
 * CONTEXT.md "Expense Photo", "Personal Expense". Black-box: seed + supertest.
 * The upload limiter is 30 per User per file — bulk photos are inserted into the DB when only a full record is needed.
 *
 * Seed: Tokyo — act owner; mint, beam, ploy editors. act has pe-coffee, pe-donki, pe-taxi.
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { readStoredFile } from "../storage/files.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";
import { activityCount, addN, expectError, mid, T } from "./qa-helpers.js";

const t = useTestDb();
const app = () => createApp(testConfig);
const P = `/api/trips/${T}/personal-expenses`;
const photosUrl = (id: string) => `${P}/${id}/photos`;
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);

const up = (id: string, user: string, file: Buffer, filename = "p.jpg", contentType = "image/jpeg") =>
  request(app()).post(photosUrl(id)).set(as(user)).attach("file", file, { filename, contentType });
const del = (url: string, user: string) => request(app()).delete(url).set(as(user));
const stored = async (id: string) => (await collections.personalExpenses().findOne({ _id: id }))?.photos ?? [];

async function create(user: string, extra: object = {}): Promise<string> {
  const res = await request(app())
    .post(P)
    .set(as(user))
    .send({ title: "ของฝาก", category: "shopping", amount: 10000, method: "cash", date: "2026-12-13", ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}

let mine: string; // mint's record
beforeEach(async () => {
  await t.reseed();
  mine = await create("mint");
});
afterEach(() => {
  vi.useRealTimers();
});

describe("delete and cleanup", () => {
  it("DELETE photo: 204, file gone, other photos kept; unknown photo → 404 photo_not_found; no Activity", async () => {
    const a = await up(mine, "mint", JPEG);
    const b = await up(mine, "mint", PNG);
    const [ka, kb] = (await stored(mine)).map((p) => p.fileKey) as [string, string];
    const n0 = await activityCount(T);
    expect((await del(`${photosUrl(mine)}/${a.body.id}`, "mint")).status).toBe(204);
    expect(await readStoredFile(ka)).toBeNull();
    expect(await readStoredFile(kb)).not.toBeNull();
    const again = await del(`${photosUrl(mine)}/${a.body.id}`, "mint");
    expectError(again, 404);
    expect(again.body.error.code).toBe("photo_not_found");
    expect(await activityCount(T)).toBe(n0);
    expect((await stored(mine)).map((p) => p._id)).toEqual([b.body.id]);
  });

  it("a photo id of another of my records is 404 photo_not_found", async () => {
    const other = await create("mint");
    const a = await up(mine, "mint", JPEG);
    const res = await del(`${photosUrl(other)}/${a.body.id}`, "mint");
    expectError(res, 404);
    expect(res.body.error.code).toBe("photo_not_found");
    expect(await stored(mine)).toHaveLength(1);
  });

  it("deleting the record removes all its files (B47) and the old URL is 404", async () => {
    const a = await up(mine, "mint", JPEG);
    await up(mine, "mint", PNG);
    const keys = (await stored(mine)).map((p) => p.fileKey);
    expect((await del(`${P}/${mine}`, "mint")).status).toBe(204);
    for (const k of keys) expect(await readStoredFile(k)).toBeNull();
    expect((await request(app()).get(pathOf(a.body.url))).status).toBe(404);
  });

  it("hard-removing a Member (B6) removes every file of all their records and none of the others'", async () => {
    await addN("editor");
    const r1 = await create("n");
    const r2 = await create("n");
    await up(r1, "n", JPEG);
    await up(r1, "n", PNG);
    await up(r2, "n", JPEG);
    await up(mine, "mint", JPEG);
    const nKeys = [...(await stored(r1)), ...(await stored(r2))].map((p) => p.fileKey);
    const keep = (await stored(mine))[0]!.fileKey;
    expect(nKeys).toHaveLength(3);
    expect((await del(`/api/trips/${T}/members/${mid(T, "n")}`, "act")).status).toBe(204);
    for (const k of nKeys) expect(await readStoredFile(k)).toBeNull();
    expect(await readStoredFile(keep)).not.toBeNull();
  });

  it("deleting the Trip removes the files of every Member's Personal Expenses", async () => {
    await up(mine, "mint", JPEG);
    await up("pe-coffee", "act", PNG);
    const keys = [...(await stored(mine)), ...(await stored("pe-coffee"))].map((p) => p.fileKey);
    expect(keys).toHaveLength(2);
    expect((await del(`/api/trips/${T}`, "act")).status).toBe(204);
    for (const k of keys) expect(await readStoredFile(k)).toBeNull();
    expect(await collections.personalExpenses().countDocuments({ tripId: T })).toBe(0);
  });
});

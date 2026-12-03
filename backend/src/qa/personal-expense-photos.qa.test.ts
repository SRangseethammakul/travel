/**
 * QA: Expense Photos on a Personal Expense (API.md B44–B47, B47a, B47b, "Expense photos"),
 * CONTEXT.md "Expense Photo", "Personal Expense". Black-box: seed + supertest.
 * The upload limiter is 30 per User per file — bulk photos are inserted into the DB when only a full record is needed.
 *
 * Seed: Tokyo — act owner; mint, beam, ploy editors. act has pe-coffee, pe-donki, pe-taxi.
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { MAX_UPLOAD_BYTES } from "../schemas/document.inputs.js";
import type { ExpensePhotoDoc } from "../schemas/models.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";
import { activityCount, addN, expectError, mid, setMember, T } from "./qa-helpers.js";

const t = useTestDb();
const app = () => createApp(testConfig);
const P = `/api/trips/${T}/personal-expenses`;
const photosUrl = (id: string) => `${P}/${id}/photos`;
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(8)]);
const PDF = Buffer.from("%PDF-1.7\n%qa\n");
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00", "binary");

const up = (id: string, user: string, file: Buffer, filename = "p.jpg", contentType = "image/jpeg") =>
  request(app()).post(photosUrl(id)).set(as(user)).attach("file", file, { filename, contentType });
const del = (url: string, user: string) => request(app()).delete(url).set(as(user));
const get = (url: string, user: string) => request(app()).get(url).set(as(user));
const stored = async (id: string) => (await collections.personalExpenses().findOne({ _id: id }))?.photos ?? [];
const fakePhotos = (id: string, n: number): ExpensePhotoDoc[] =>
  Array.from({ length: n }, (_, i) => ({
    _id: `ph${i}`,
    fileKey: `${T}/personal-expenses/${id}/ph${i}`,
    mime: "image/jpeg",
    size: 1,
    uploadedBy: mid(T, "mint"),
    createdAt: new Date(),
  }));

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

describe("access: only the owner of the record", () => {
  it("no User → 401", async () => {
    expectError(await request(app()).post(photosUrl(mine)).attach("file", JPEG, "p.jpg"), 401);
    expectError(await request(app()).delete(`${photosUrl(mine)}/x`), 401);
  });

  it("another Member of any role (owner, editor, viewer) gets 404 personal_expense_not_found — identical to an unknown id", async () => {
    await setMember(mid(T, "ploy"), { role: "viewer" });
    const p = await up(mine, "mint", JPEG);
    const unknown = await up("no-such-id", "act", JPEG);
    expectError(unknown, 404);
    expect(unknown.body.error.code).toBe("personal_expense_not_found");
    for (const user of ["act", "beam", "ploy"]) {
      const upRes = await up(mine, user, JPEG);
      expectError(upRes, 404);
      expect(upRes.body).toEqual(unknown.body); // no hint that the record exists
      const delRes = await del(`${photosUrl(mine)}/${p.body.id}`, user);
      expectError(delRes, 404);
      expect(delRes.body.error.code).toBe("personal_expense_not_found");
    }
    expect(await stored(mine)).toHaveLength(1);
  });

  it("non-Member, pending and removed Members get 404; a viewer may use their own record", async () => {
    expectError(await up(mine, "n", JPEG), 404); // n is not in Tokyo
    for (const status of ["pending", "removed"] as const) {
      await collections.members().deleteMany({ _id: mid(T, "n") });
      await addN("viewer", status);
      expectError(await up(mine, "n", JPEG), 404);
      expectError(await get(P, "n"), 404);
    }
    await collections.members().deleteMany({ _id: mid(T, "n") });
    await addN("viewer", "active");
    const viewerRec = await create("n");
    expect((await up(viewerRec, "n", PNG)).status).toBe(201);
  });

  it("a group Expense id on the personal path, and a personal id on the group path, are 404 for photos", async () => {
    expectError(await up("e-ramen", "mint", JPEG), 404);
    const asGroup = await request(app()).post(`/api/trips/${T}/expenses/${mine}/photos`).set(as("act")).attach("file", JPEG, "p.jpg");
    expectError(asGroup, 404);
    expect(asGroup.body.error.code).toBe("expense_not_found");
  });

  it("a personal record of another trip is 404 through this trip's path", async () => {
    const jp = await request(app())
      .post("/api/trips/japan-spring/personal-expenses")
      .set(as("act"))
      .send({ title: "x", category: "food", amount: 100, method: "cash", date: "2027-03-21" });
    expect(jp.status).toBe(201);
    expectError(await up(jp.body.id, "act", JPEG), 404);
  });
});

describe("privacy: photos never reach anyone else", () => {
  it("list (B44) of other Members never contains my record or photo; A11 has no personal photos; the owner sees theirs", async () => {
    const p = await up(mine, "mint", JPEG);
    for (const user of ["act", "beam", "ploy"]) {
      const list = await get(P, user);
      expect(list.status).toBe(200);
      expect(JSON.stringify(list.body)).not.toContain(mine);
      expect(JSON.stringify(list.body)).not.toContain(p.body.id);
      expect(JSON.stringify(list.body)).not.toContain("/personal-expenses/");
    }
    const group = await get(`/api/trips/${T}/expenses`, "act");
    expect(JSON.stringify(group.body)).not.toContain(p.body.id);
    const own = await get(P, "mint");
    expect(own.body.find((r: { id: string }) => r.id === mine).photos.map((x: { id: string }) => x.id)).toEqual([p.body.id]);
    expect(JSON.stringify(own.body)).not.toMatch(/fileKey|_id/);
  });

  it("Summary / Balances / Activity are untouched by Personal Expense photos", async () => {
    const urls = ["balances", "summary"].map((x) => `/api/trips/${T}/${x}`);
    const before = await Promise.all(urls.map(async (u) => (await get(u, "act")).body));
    const n0 = await activityCount(T);
    const p = await up(mine, "mint", JPEG);
    await del(`${photosUrl(mine)}/${p.body.id}`, "mint");
    expect(await Promise.all(urls.map(async (u) => (await get(u, "act")).body))).toEqual(before);
    expect(await activityCount(T)).toBe(n0);
  });
});

describe("file validation", () => {
  it("type comes from the bytes: JPEG named .pdf OK; PDF named .jpg, GIF, empty → 400; PNG/WebP/HEIC OK", async () => {
    const ok = await up(mine, "mint", JPEG, "a.pdf", "application/pdf");
    expect(ok.status).toBe(201);
    expect(ok.body.mime).toBe("image/jpeg");
    const pdf = await up(mine, "mint", PDF);
    expectError(pdf, 400);
    expect(pdf.body.error.code).toBe("unsupported_file_type");
    expectError(await up(mine, "mint", GIF), 400);
    expectError(await up(mine, "mint", Buffer.alloc(0)), 400);
    for (const [file, mime] of [[PNG, "image/png"], [WEBP, "image/webp"], [HEIC, "image/heic"]] as const) {
      const r = await up(mine, "mint", file, "x.bin", "application/octet-stream");
      expect(r.status).toBe(201);
      expect(r.body.mime).toBe(mime);
    }
    expect(await stored(mine)).toHaveLength(4);
  });

  it("missing file / wrong field / two files → 400; over MAX_UPLOAD_BYTES → 413", async () => {
    expect((await request(app()).post(photosUrl(mine)).set(as("mint")).field("a", "b")).body.error.code).toBe("file_required");
    expectError(await request(app()).post(photosUrl(mine)).set(as("mint")).attach("photo", JPEG, "p.jpg"), 400);
    expectError(await request(app()).post(photosUrl(mine)).set(as("mint")).attach("file", JPEG, "a.jpg").attach("file", PNG, "b.png"), 400);
    const big = await up(mine, "mint", Buffer.concat([JPEG, Buffer.alloc(MAX_UPLOAD_BYTES)]));
    expectError(big, 413);
    expect(big.body.error.code).toBe("file_too_large");
    expect(await stored(mine)).toHaveLength(0);
  });
});

describe("photo limit (max 10)", () => {
  it("11th → 409 photo_limit; a freed slot is usable", async () => {
    await collections.personalExpenses().updateOne({ _id: mine }, { $set: { photos: fakePhotos(mine, 10) } });
    const res = await up(mine, "mint", JPEG);
    expectError(res, 409);
    expect(res.body.error.code).toBe("photo_limit");
    expect((await del(`${photosUrl(mine)}/ph3`, "mint")).status).toBe(204);
    expect((await up(mine, "mint", JPEG)).status).toBe(201);
  });

  it("three concurrent uploads at 9 → one 201, two 409, 10 stored", async () => {
    await collections.personalExpenses().updateOne({ _id: mine }, { $set: { photos: fakePhotos(mine, 9) } });
    const results = await Promise.all([up(mine, "mint", JPEG), up(mine, "mint", PNG), up(mine, "mint", WEBP)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await stored(mine)).toHaveLength(10);
  });

  it("the cap is per record, not per Member", async () => {
    const other = await create("mint");
    await collections.personalExpenses().updateOne({ _id: mine }, { $set: { photos: fakePhotos(mine, 10) } });
    expect((await up(other, "mint", JPEG)).status).toBe(201);
  });
});

describe("views and PATCH (B44, B45, B46)", () => {
  it("photo shape, oldest first, signed URL under /personal-expenses/ opens for anyone holding it", async () => {
    const a = await up(mine, "mint", JPEG);
    const b = await up(mine, "mint", PNG);
    expect(a.body).toEqual({
      id: expect.any(String),
      mime: "image/jpeg",
      size: JPEG.length,
      uploadedBy: mid(T, "mint"),
      createdAt: expect.stringMatching(/Z$/),
      url: expect.stringContaining(`/api/files/personal-expenses/${mine}/photos/${a.body.id}?`),
      urlExpiresAt: expect.stringMatching(/Z$/),
    });
    const list = await get(P, "mint");
    expect(list.body.find((r: { id: string }) => r.id === mine).photos.map((p: { id: string }) => p.id)).toEqual([a.body.id, b.body.id]);
    const file = await request(app()).get(pathOf(b.body.url)).responseType("blob");
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(Buffer.isBuffer(file.body) && file.body.equals(PNG)).toBe(true);
  });

  it("old record without a `photos` field reads as [] on B44 and B46", async () => {
    await collections.personalExpenses().updateMany({}, { $unset: { photos: "" } });
    const list = await get(P, "act");
    expect(list.body.length).toBeGreaterThan(0);
    for (const r of list.body) expect(r.photos).toEqual([]);
    const patch = await request(app()).patch(`${P}/pe-coffee`).set(as("act")).send({ title: "กาแฟ" });
    expect(patch.status).toBe(200);
    expect(patch.body.photos).toEqual([]);
  });

  it("POST returns photos: []; POST / PATCH with a `photos` field cannot plant or clear photos", async () => {
    const planted = await request(app())
      .post(P)
      .set(as("mint"))
      .send({ title: "x", category: "food", amount: 100, method: "cash", date: "2026-12-13", photos: fakePhotos("x", 2) });
    if (planted.status === 201) {
      expect(planted.body.photos).toEqual([]);
      expect(await stored(planted.body.id)).toHaveLength(0);
    } else expectError(planted, 400);
    const a = await up(mine, "mint", JPEG);
    const res = await request(app()).patch(`${P}/${mine}`).set(as("mint")).send({ photos: [] });
    if (res.status === 200) expect(res.body.photos.map((p: { id: string }) => p.id)).toEqual([a.body.id]);
    else expectError(res, 400);
    expect(await stored(mine)).toHaveLength(1);
  });

  it("PATCH (title, amount, method card → cash, note) keeps the photos; `note: null` removes the note only", async () => {
    const a = await up(mine, "mint", JPEG);
    const send = (b: object) => request(app()).patch(`${P}/${mine}`).set(as("mint")).send(b);
    for (const body of [{ title: "ใหม่" }, { amount: 5000 }, { method: "card", cardName: "UOB" }, { method: "cash" }, { note: "ซื้อของฝาก" }]) {
      const r = await send(body);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.photos.map((p: { id: string }) => p.id)).toEqual([a.body.id]);
    }
    expect((await get(P, "mint")).body.find((r: { id: string }) => r.id === mine).note).toBe("ซื้อของฝาก");
    const gone = await send({ note: null });
    expect(gone.status).toBe(200);
    expect(gone.body).not.toHaveProperty("note");
    expect(gone.body.photos).toHaveLength(1);
    expect(await collections.personalExpenses().findOne({ _id: mine })).not.toHaveProperty("note");
  });
});

describe("signed file URLs", () => {
  it("missing / tampered / future-dated / cross-photo / cross-kind signatures → 403; deleted photo → 404", async () => {
    const a = await up(mine, "mint", JPEG);
    const b = await up(mine, "mint", PNG);
    const u = new URL(a.body.url);
    const exp = u.searchParams.get("exp")!;
    const sig = u.searchParams.get("sig")!;
    for (const q of ["", `?exp=${exp}`, `?sig=${sig}`, `?exp=${Number(exp) + 3_600_000}&sig=${sig}`, `?exp=${exp}&sig=${sig}x`]) {
      expect((await request(app()).get(u.pathname + q)).status, q).toBe(403);
    }
    expect((await request(app()).get(u.pathname.replace(a.body.id, b.body.id) + `?exp=${exp}&sig=${sig}`)).status).toBe(403);
    // a group-Expense photo signature on the personal path (same id segments)
    const g = await request(app()).post("/api/trips/tokyo-winter/expenses/e-ramen/photos").set(as("mint")).attach("file", JPEG, "p.jpg");
    const gq = new URL(g.body.url).search;
    expect((await request(app()).get(u.pathname + gq)).status).toBe(403);
    expect((await del(`${photosUrl(mine)}/${a.body.id}`, "mint")).status).toBe(204);
    expect((await request(app()).get(pathOf(a.body.url))).status).toBe(404);
  });

  it("expires after the lifetime", async () => {
    const a = await up(mine, "mint", JPEG);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(a.body.urlExpiresAt) + 1_000);
    expect((await request(app()).get(pathOf(a.body.url))).status).toBe(403);
  });
});

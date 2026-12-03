/**
 * QA: Expense Photos on a group Expense (API.md B31a, B31b, A11, A12, B29, B30, "Expense photos"),
 * CONTEXT.md "Expense Photo". Black-box: seed + supertest; the DB / disk are read only to check
 * cleanup and old documents. The upload limiter is 30 per User per file, so this file keeps each
 * User under that (bulk photos are inserted straight into the DB when a test only needs a full Expense).
 *
 * Seed: Tokyo — act owner; mint, beam, ploy editors. e-ramen created by mint, e-hotel by act.
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { MAX_UPLOAD_BYTES } from "../schemas/document.inputs.js";
import type { ExpensePhotoDoc } from "../schemas/models.js";
import { readStoredFile } from "../storage/files.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";
import { activityCount, addN, expectError, J, mid, setMember, T } from "./qa-helpers.js";

const t = useTestDb();
const app = () => createApp(testConfig);
const E = "e-ramen"; // created by mint (editor)
const EO = "e-hotel"; // created by act (owner)
const base = (tripId = T, id = E) => `/api/trips/${tripId}/expenses/${id}`;
const photosUrl = (id = E, tripId = T) => `${base(tripId, id)}/photos`;
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(8)]);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00", "binary");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
const PDF = Buffer.from("%PDF-1.7\n%qa\n");

const up = (url: string, user: string, file: Buffer, filename = "p.jpg", contentType = "image/jpeg") =>
  request(app()).post(url).set(as(user)).attach("file", file, { filename, contentType });
const del = (url: string, user: string) => request(app()).delete(url).set(as(user));
const get = (url: string, user: string) => request(app()).get(url).set(as(user));
const fetchFile = (url: string) => request(app()).get(pathOf(url)).responseType("blob");
const stored = async (id = E) => (await collections.expenses().findOne({ _id: id }))?.photos ?? [];
const fakePhotos = (id: string, n: number): ExpensePhotoDoc[] =>
  Array.from({ length: n }, (_, i) => ({
    _id: `ph${i}`,
    fileKey: `${T}/expenses/${id}/ph${i}`,
    mime: "image/jpeg",
    size: 1,
    uploadedBy: mid(T, "mint"),
    createdAt: new Date(),
  }));

/** An Expense in Japan (seed has none there): act is owner, beam is not a Member. */
async function japanExpense(): Promise<string> {
  const res = await request(app())
    .post(`/api/trips/${J}/expenses`)
    .set(as("act"))
    .send({ title: "ตั๋ว", category: "transport", payerId: mid(J, "act"), method: "cash", amount: 10000, splitMode: "equal", shares: [{ memberId: mid(J, "act") }], date: "2027-03-21" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}

beforeEach(() => t.reseed());
afterEach(() => {
  vi.useRealTimers();
});

describe("access", () => {
  it("no User → 401 on upload and delete", async () => {
    expectError(await request(app()).post(photosUrl()).attach("file", JPEG, "p.jpg"), 401);
    expectError(await request(app()).delete(`${photosUrl()}/x`), 401);
  });

  it("a non-Member, a pending Member and a removed Member get 404 (never 403) on upload and delete", async () => {
    const mine = await up(photosUrl(), "mint", JPEG);
    expect(mine.status).toBe(201);
    // beam is not a Member of Japan; n is pending / removed in Tokyo.
    const other = await japanExpense();
    expectError(await up(photosUrl(other, J), "beam", JPEG), 404);
    expectError(await del(`${photosUrl(other, J)}/x`, "beam"), 404);
    for (const status of ["pending", "removed"] as const) {
      await collections.members().deleteMany({ _id: mid(T, "n") });
      await addN("editor", status);
      expectError(await up(photosUrl(), "n", JPEG), 404);
      expectError(await del(`${photosUrl()}/${mine.body.id}`, "n"), 404);
      expectError(await get(base(), "n"), 404);
    }
    expect(await stored()).toHaveLength(1);
  });

  it("editor who did not create it → 403 with Thai error shape; viewer → 403; owner may touch any Expense", async () => {
    await setMember(mid(T, "ploy"), { role: "viewer" });
    expectError(await up(photosUrl(), "beam", JPEG), 403);
    expectError(await up(photosUrl(), "ploy", JPEG), 403);
    expectError(await up(photosUrl(EO), "mint", JPEG), 403); // mint is creator of e-ramen only
    expect(await stored()).toHaveLength(0);
    expect(await stored(EO)).toHaveLength(0);

    const byOwner = await up(photosUrl(), "act", PNG);
    expect(byOwner.status).toBe(201);
    expect(byOwner.body.uploadedBy).toBe(mid(T, "act"));
    // the creator-editor may delete a photo the owner added (it is their Expense)
    expect((await del(`${photosUrl()}/${byOwner.body.id}`, "mint")).status).toBe(204);
  });

  it("delete: another editor and a viewer → 403 (photo stays); viewer check beats unknown photo id", async () => {
    await setMember(mid(T, "ploy"), { role: "viewer" });
    const p = await up(photosUrl(), "mint", JPEG);
    expectError(await del(`${photosUrl()}/${p.body.id}`, "beam"), 403);
    expectError(await del(`${photosUrl()}/${p.body.id}`, "ploy"), 403);
    expectError(await del(`${photosUrl()}/nope`, "ploy"), 403);
    expect(await stored()).toHaveLength(1);
  });

  it("an Expense of another trip or an unknown Expense is 404 expense_not_found on upload and delete", async () => {
    const jp = await japanExpense();
    const viaTokyo = await up(photosUrl(jp), "act", JPEG); // Japan expense through Tokyo's path
    expectError(viaTokyo, 404);
    expect(viaTokyo.body.error.code).toBe("expense_not_found");
    expectError(await up(photosUrl("nope"), "act", JPEG), 404);
    expectError(await del(`${photosUrl("nope")}/x`, "act"), 404);
    expect(await stored(jp)).toHaveLength(0);
  });

  it("a photo id of another Expense is 404 photo_not_found and removes nothing", async () => {
    const a = await up(photosUrl(E), "act", JPEG);
    const res = await del(`${photosUrl(EO)}/${a.body.id}`, "act");
    expectError(res, 404);
    expect(res.body.error.code).toBe("photo_not_found");
    expect(await stored(E)).toHaveLength(1);
  });
});

describe("file validation (type is read from the bytes)", () => {
  it("JPEG bytes sent as .pdf / application/pdf are accepted as image/jpeg; PDF bytes sent as .jpg / image/jpeg are 400", async () => {
    const ok = await up(photosUrl(), "act", JPEG, "scan.pdf", "application/pdf");
    expect(ok.status).toBe(201);
    expect(ok.body.mime).toBe("image/jpeg");
    const bad = await up(photosUrl(), "act", PDF, "photo.jpg", "image/jpeg");
    expectError(bad, 400);
    expect(bad.body.error.code).toBe("unsupported_file_type");
    expect(await stored()).toHaveLength(1);
  });

  it("PNG, WebP and HEIC are accepted with the mime from the bytes; GIF, SVG, text and an empty file are 400", async () => {
    for (const [file, mime] of [[PNG, "image/png"], [WEBP, "image/webp"], [HEIC, "image/heic"]] as const) {
      const res = await up(photosUrl(), "act", file, "x.bin", "application/octet-stream");
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body.mime).toBe(mime);
      expect(res.body.size).toBe(file.length);
    }
    for (const bad of [GIF, SVG, Buffer.from("hello"), Buffer.alloc(0)]) {
      const res = await up(photosUrl(), "mint", bad, "x.jpg", "image/jpeg");
      expectError(res, 400);
    }
    expect(await stored()).toHaveLength(3);
  });

  it("no file, a wrong field name or two files → 400 in the error shape (not 500)", async () => {
    expectError(await request(app()).post(photosUrl()).set(as("act")).field("x", "y"), 400);
    expectError(await request(app()).post(photosUrl()).set(as("act")).attach("photo", JPEG, "p.jpg"), 400);
    expectError(
      await request(app()).post(photosUrl()).set(as("act")).attach("file", JPEG, "a.jpg").attach("file", PNG, "b.png"),
      400,
    );
    expect(await stored()).toHaveLength(0);
  });

  it("MAX_UPLOAD_BYTES exactly is accepted; one byte more is 413 file_too_large and leaves nothing stored", async () => {
    const exact = Buffer.concat([JPEG, Buffer.alloc(MAX_UPLOAD_BYTES - JPEG.length)]);
    const ok = await up(photosUrl(), "act", exact);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.size).toBe(MAX_UPLOAD_BYTES);
    const tooBig = await up(photosUrl(), "act", Buffer.concat([exact, Buffer.from([0])]));
    expectError(tooBig, 413);
    expect(tooBig.body.error.code).toBe("file_too_large");
    expect(await stored()).toHaveLength(1);
  });
});

describe("photo limit (max 10)", () => {
  it("11th photo → 409 photo_limit; deleting one frees a slot", async () => {
    await collections.expenses().updateOne({ _id: E }, { $set: { photos: fakePhotos(E, 10) } });
    const res = await up(photosUrl(), "mint", JPEG);
    expectError(res, 409);
    expect(res.body.error.code).toBe("photo_limit");
    expect((await del(`${photosUrl()}/ph0`, "mint")).status).toBe(204);
    expect((await up(photosUrl(), "mint", JPEG)).status).toBe(201);
    expect(await stored()).toHaveLength(10);
  });

  it("three concurrent uploads at 9 photos → exactly one 201, two 409, exactly 10 stored", async () => {
    await collections.expenses().updateOne({ _id: E }, { $set: { photos: fakePhotos(E, 9) } });
    const results = await Promise.all([up(photosUrl(), "mint", JPEG), up(photosUrl(), "act", PNG), up(photosUrl(), "mint", WEBP)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await stored()).toHaveLength(10);
    // the losers must not leave their files behind
    const keys = new Set((await stored()).map((p) => p.fileKey));
    expect(keys.size).toBe(10);
  });
});

describe("views (A11, A12, B29, B30)", () => {
  it("every Member incl. a viewer sees photos on A11 and A12 with a signed URL that opens; a non-Member gets 404", async () => {
    await setMember(mid(T, "ploy"), { role: "viewer" });
    const a = await up(photosUrl(), "mint", JPEG);
    const list = await get(`/api/trips/${T}/expenses`, "ploy");
    const one = await get(base(), "ploy");
    expect(list.status).toBe(200);
    const fromList = list.body.find((e: { id: string }) => e.id === E);
    for (const photos of [fromList.photos, one.body.photos]) {
      expect(photos).toHaveLength(1);
      expect(photos[0]).toEqual({
        id: a.body.id,
        mime: "image/jpeg",
        size: JPEG.length,
        uploadedBy: mid(T, "mint"),
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        url: expect.stringContaining(`/api/files/expenses/${E}/photos/${a.body.id}?`),
        urlExpiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
      });
    }
    const file = await fetchFile(one.body.photos[0].url);
    expect(file.status).toBe(200);
    expect(Buffer.isBuffer(file.body) && file.body.equals(JPEG)).toBe(true);
    expect(JSON.stringify([list.body, one.body])).not.toMatch(/fileKey|_id/);
    expectError(await get(base(), "n"), 404); // n is not a Member of Tokyo
  });

  it("photos is [] for an Expense without any, and for an old document that has no `photos` field at all", async () => {
    await collections.expenses().updateMany({}, { $unset: { photos: "" } });
    const one = await get(base(), "act");
    expect(one.body.photos).toEqual([]);
    const list = await get(`/api/trips/${T}/expenses`, "act");
    for (const e of list.body) expect(e.photos).toEqual([]);
    // PATCH on an old document still answers with photos: []
    const patch = await request(app()).patch(base()).set(as("mint")).send({ title: "ราเมงใหม่" });
    expect(patch.status).toBe(200);
    expect(patch.body.photos).toEqual([]);
  });

  it("photos are oldest first and the URL lifetime is about 15 minutes", async () => {
    const a = await up(photosUrl(), "act", JPEG);
    const b = await up(photosUrl(), "act", PNG);
    const c = await up(photosUrl(), "act", WEBP);
    const one = await get(base(), "mint");
    expect(one.body.photos.map((p: { id: string }) => p.id)).toEqual([a.body.id, b.body.id, c.body.id]);
    const ttl = Date.parse(a.body.urlExpiresAt) - Date.now();
    expect(ttl).toBeGreaterThan(13 * 60_000);
    expect(ttl).toBeLessThanOrEqual(15 * 60_000 + 2_000);
  });

  it("POST (B29) answers photos: []; a body with `photos` cannot plant photos or file keys", async () => {
    const body = { title: "ใหม่", category: "food", payerId: mid(T, "mint"), method: "cash", amount: 10000, splitMode: "equal", shares: [{ memberId: mid(T, "mint") }], date: "2026-12-13" };
    const plain = await request(app()).post(`/api/trips/${T}/expenses`).set(as("mint")).send(body);
    expect(plain.status, JSON.stringify(plain.body)).toBe(201);
    expect(plain.body.photos).toEqual([]);
    const planted = await request(app())
      .post(`/api/trips/${T}/expenses`)
      .set(as("mint"))
      .send({ ...body, photos: fakePhotos("x", 2) });
    if (planted.status === 201) expect(planted.body.photos).toEqual([]);
    else expectError(planted, 400);
    if (planted.status === 201) expect(await stored(planted.body.id)).toHaveLength(0);
  });
});

describe("PATCH (B30) keeps photos, Slip and note behave", () => {
  it("PATCH of title / amount+shares / method / slipDocId:null keeps every photo", async () => {
    const a = await up(photosUrl(), "mint", JPEG);
    const before = await stored();
    const send = (b: object) => request(app()).patch(base()).set(as("mint")).send(b);
    const r1 = await send({ title: "ใหม่", method: "card", cardName: "UOB" });
    const r2 = await send({ amount: 240000, splitMode: "equal", shares: ["act", "mint"].map((k) => ({ memberId: mid(T, k) })) });
    const r3 = await send({ slipDocId: null });
    for (const r of [r1, r2, r3]) {
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.photos.map((p: { id: string }) => p.id)).toEqual([a.body.id]);
    }
    expect(await stored()).toEqual(before);
  });

  it("PATCH with a `photos` field cannot replace or clear photos", async () => {
    const a = await up(photosUrl(), "mint", JPEG);
    const res = await request(app()).patch(base()).set(as("mint")).send({ photos: [] });
    if (res.status === 200) expect(res.body.photos.map((p: { id: string }) => p.id)).toEqual([a.body.id]);
    else expectError(res, 400);
    expect(await stored()).toHaveLength(1);
  });

  it("note round-trips on POST/PATCH/GET, `note: null` removes the key, 2000 chars ok, 2001 → 400; photos untouched", async () => {
    await up(photosUrl(), "mint", JPEG);
    const set = await request(app()).patch(base()).set(as("mint")).send({ note: "ซื้อของที่ร้านยาและขนม" });
    expect(set.status).toBe(200);
    expect(set.body.note).toBe("ซื้อของที่ร้านยาและขนม");
    expect((await get(base(), "ploy")).body.note).toBe("ซื้อของที่ร้านยาและขนม");
    expect((await get(`/api/trips/${T}/expenses`, "ploy")).body.find((e: { id: string }) => e.id === E).note).toBe("ซื้อของที่ร้านยาและขนม");
    const long = await request(app()).patch(base()).set(as("mint")).send({ note: "ก".repeat(2000) });
    expect(long.status).toBe(200);
    expectError(await request(app()).patch(base()).set(as("mint")).send({ note: "ก".repeat(2001) }), 400);
    const gone = await request(app()).patch(base()).set(as("mint")).send({ note: null });
    expect(gone.status).toBe(200);
    expect(gone.body).not.toHaveProperty("note");
    expect(gone.body.photos).toHaveLength(1);
    expect((await get(base(), "act")).body).not.toHaveProperty("note");
    expect((await collections.expenses().findOne({ _id: E }))).not.toHaveProperty("note");
  });

  it("Slip is unchanged by photos: adding / deleting a photo keeps slipDocId and its Document", async () => {
    const doc = await collections.documents().findOne({ tripId: T });
    expect(doc).not.toBeNull();
    const withSlip = await request(app()).patch(base()).set(as("mint")).send({ method: "promptpay", slipDocId: doc!._id });
    expect(withSlip.status, JSON.stringify(withSlip.body)).toBe(200);
    const p = await up(photosUrl(), "mint", JPEG);
    expect((await get(base(), "mint")).body.slipDocId).toBe(doc!._id);
    expect((await del(`${photosUrl()}/${p.body.id}`, "mint")).status).toBe(204);
    expect((await get(base(), "mint")).body.slipDocId).toBe(doc!._id);
    expect(await collections.documents().findOne({ _id: doc!._id })).not.toBeNull();
  });
});

describe("signed file URLs", () => {
  it("no exp / no sig / garbage → 403; exp pushed into the future with the old sig → 403; path swapped to another Expense or photo → 403/404", async () => {
    const a = await up(photosUrl(), "act", JPEG);
    const b = await up(photosUrl(), "act", PNG);
    const u = new URL(a.body.url);
    const exp = u.searchParams.get("exp")!;
    const sig = u.searchParams.get("sig")!;
    const p = u.pathname;
    for (const q of ["", `?exp=${exp}`, `?sig=${sig}`, "?exp=abc&sig=abc", `?exp=${Number(exp) + 3_600_000}&sig=${sig}`, `?exp=${exp}&sig=${sig}x`]) {
      const res = await request(app()).get(p + q);
      expect(res.status, `query ${q}`).toBe(403);
    }
    const otherPhoto = p.replace(a.body.id, b.body.id) + `?exp=${exp}&sig=${sig}`;
    expect((await request(app()).get(otherPhoto)).status).toBe(403);
    const otherExpense = p.replace(`/expenses/${E}/`, `/expenses/${EO}/`) + `?exp=${exp}&sig=${sig}`;
    expect([403, 404]).toContain((await request(app()).get(otherExpense)).status);
    // the real one still opens
    expect((await fetchFile(a.body.url)).status).toBe(200);
  });

  it("a URL stops working after it expires (16 minutes later)", async () => {
    const a = await up(photosUrl(), "act", JPEG);
    expect((await fetchFile(a.body.url)).status).toBe(200);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(a.body.urlExpiresAt) + 1_000);
    expect((await request(app()).get(pathOf(a.body.url))).status).toBe(403);
  });

  it("a Place-photo or Document signature cannot open an Expense photo path", async () => {
    const a = await up(photosUrl(), "act", JPEG);
    const place = (await get(`/api/trips/${T}/places`, "act")).body.find((p: { photos: unknown[] }) => p.photos.length > 0);
    const sigOf = (url: string) => new URL(url).search;
    if (place) {
      expect((await request(app()).get(`${new URL(a.body.url).pathname}${sigOf(place.photos[0].url)}`)).status).toBe(403);
    }
    const docUrl = (await get(`/api/trips/${T}/documents/${(await collections.documents().findOne({ tripId: T }))!._id}/url`, "act")).body.url as string;
    expect((await request(app()).get(`${new URL(a.body.url).pathname}${sigOf(docUrl)}`)).status).toBe(403);
  });

  it("after the photo or the Expense is deleted the old URL is 404 and the file is gone", async () => {
    const a = await up(photosUrl(), "act", JPEG);
    const b = await up(photosUrl(), "act", PNG);
    const [keyA, keyB] = (await stored()).map((p) => p.fileKey) as [string, string];
    expect((await del(`${photosUrl()}/${a.body.id}`, "act")).status).toBe(204);
    expect((await request(app()).get(pathOf(a.body.url))).status).toBe(404);
    expect(await readStoredFile(keyA)).toBeNull();
    expect((await del(base(), "mint")).status).toBe(204);
    expect((await request(app()).get(pathOf(b.body.url))).status).toBe(404);
    expect(await readStoredFile(keyB)).toBeNull();
  });
});

describe("side effects", () => {
  it("upload and delete add no Activity entry; Net Balances and trip total do not change", async () => {
    const act0 = await activityCount(T);
    const bal0 = (await get(`/api/trips/${T}/balances`, "act")).body;
    const a = await up(photosUrl(), "mint", JPEG);
    await del(`${photosUrl()}/${a.body.id}`, "mint");
    expect(await activityCount(T)).toBe(act0);
    expect((await get(`/api/trips/${T}/balances`, "act")).body).toEqual(bal0);
    const feed = (await get(`/api/trips/${T}/activity`, "act")).body;
    expect(JSON.stringify(feed)).not.toContain("รูป");
  });

  it("deleting an Expense with several photos removes every file; other Expenses' photos survive", async () => {
    await up(photosUrl(E), "mint", JPEG);
    await up(photosUrl(E), "mint", PNG);
    await up(photosUrl(EO), "act", JPEG);
    const keys = (await stored(E)).map((p) => p.fileKey);
    const keep = (await stored(EO))[0]!.fileKey;
    expect((await del(base(), "mint")).status).toBe(204);
    for (const k of keys) expect(await readStoredFile(k)).toBeNull();
    expect(await readStoredFile(keep)).not.toBeNull();
  });

  it("deleting the Trip removes the photo files of every Expense in it", async () => {
    await up(photosUrl(E), "mint", JPEG);
    await up(photosUrl(EO), "act", PNG);
    const keys = [...(await stored(E)), ...(await stored(EO))].map((p) => p.fileKey);
    expect(keys).toHaveLength(2);
    expect((await del(`/api/trips/${T}`, "act")).status).toBe(204);
    for (const k of keys) expect(await readStoredFile(k)).toBeNull();
    expect(await collections.expenses().countDocuments({ tripId: T })).toBe(0);
  });
});

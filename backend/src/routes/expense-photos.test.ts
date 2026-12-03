/** Expense photos (B31a/b, B47a/b): group Expense and Personal Expense, signed URLs, cap, permissions, cleanup. */
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { MAX_UPLOAD_BYTES } from "../schemas/document.inputs.js";
import type { ExpensePhotoDoc } from "../schemas/models.js";
import { readStoredFile } from "../storage/files.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";

const t = useTestDb();
const app = () => createApp(testConfig);
const T = "tokyo-winter";
const E = "e-ramen"; // created by mint (editor)
const EO = "e-hotel"; // created by act (owner)
const groupUrl = (id = E) => `/api/trips/${T}/expenses/${id}/photos`;
const personalUrl = (id: string) => `/api/trips/${T}/personal-expenses/${id}/photos`;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const PDF = Buffer.from("%PDF-1.7\n%test\n");
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;

const up = (url: string, user: string, file: Buffer) => request(app()).post(url).set(as(user)).attach("file", file, "p.jpg");
const stored = async (id = E) => (await collections.expenses().findOne({ _id: id }))?.photos ?? [];
const storedPersonal = async (id: string) => (await collections.personalExpenses().findOne({ _id: id }))?.photos ?? [];
const activityCount = () => collections.activities().countDocuments({ tripId: T });

let personalId: string; // mint's own Personal Expense

beforeEach(async () => {
  await t.reseed();
  await collections.members().insertOne({
    _id: `${T}:n`, tripId: T, userId: "n", displayName: "N", role: "viewer", status: "active", color: "slate", createdAt: new Date(),
  });
  const res = await request(app())
    .post(`/api/trips/${T}/personal-expenses`)
    .set(as("mint"))
    .send({ title: "ของฝาก", category: "shopping", amount: 10_000, method: "cash", date: "2026-12-13" });
  personalId = res.body.id;
});

describe("group Expense photos", () => {
  it("creator uploads: 201 with the photo view, no fileKey, no Activity", async () => {
    const before = await activityCount();
    const res = await up(groupUrl(), "mint", JPEG);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      mime: "image/jpeg",
      size: JPEG.length,
      uploadedBy: `${T}:mint`,
      createdAt: expect.any(String),
      url: expect.stringContaining(`/api/files/expenses/${E}/photos/`),
      urlExpiresAt: expect.any(String),
    });
    expect((await stored())[0]!.fileKey).toBe(`${T}/expenses/${E}/${res.body.id}`);
    expect(await activityCount()).toBe(before);
  });

  it("the owner may add to any Expense; another editor and a viewer may not (403)", async () => {
    expect((await up(groupUrl(), "act", PNG)).status).toBe(201);
    expect((await up(groupUrl(), "beam", JPEG)).status).toBe(403);
    expect((await up(groupUrl(), "n", JPEG)).status).toBe(403);
    expect(await stored()).toHaveLength(1);
  });

  it("404 for a non-Member of the trip and for an unknown Expense", async () => {
    expect((await up("/api/trips/khao-yai/expenses/x/photos", "n", JPEG)).status).toBe(404);
    expect((await up(groupUrl("nope"), "mint", JPEG)).status).toBe(404);
  });

  it("rejects a PDF and a missing file with 400, an oversize file with 413", async () => {
    const pdf = await up(groupUrl(), "mint", PDF);
    expect(pdf.status).toBe(400);
    expect(pdf.body.error.code).toBe("unsupported_file_type");
    const none = await request(app()).post(groupUrl()).set(as("mint")).field("x", "y");
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe("file_required");
    expect((await up(groupUrl(), "mint", Buffer.concat([JPEG, Buffer.alloc(MAX_UPLOAD_BYTES)]))).status).toBe(413);
    expect(await stored()).toHaveLength(0);
  });

  it("the 11th photo is 409 photo_limit, also when uploads race", async () => {
    const results = await Promise.all(Array.from({ length: 13 }, () => up(groupUrl(), "mint", JPEG)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    const rejected = results.filter((r) => r.status === 409);
    expect(rejected).toHaveLength(3);
    expect(rejected[0]!.body.error.code).toBe("photo_limit");
    expect(await stored()).toHaveLength(10);
    expect((await up(groupUrl(), "mint", JPEG)).status).toBe(409);
  });

  it("A11, A12, B29 and B30 carry photos ([] when none, oldest first); the note round-trips; PATCH keeps the photos", async () => {
    const a = await up(groupUrl(), "mint", JPEG);
    const b = await up(groupUrl(), "mint", PNG);
    const list = await request(app()).get(`/api/trips/${T}/expenses`).set(as("n"));
    const ramen = list.body.find((e: { id: string }) => e.id === E);
    expect(ramen.photos.map((p: { id: string }) => p.id)).toEqual([a.body.id, b.body.id]);
    expect(list.body.find((e: { id: string }) => e.id === EO).photos).toEqual([]);
    const one = await request(app()).get(`/api/trips/${T}/expenses/${E}`).set(as("n"));
    expect(one.body.photos).toHaveLength(2);

    const patch = await request(app()).patch(`/api/trips/${T}/expenses/${E}`).set(as("mint")).send({ note: "มื้อค่ำ" });
    expect(patch.status).toBe(200);
    expect(patch.body.note).toBe("มื้อค่ำ");
    expect(patch.body.photos).toHaveLength(2);
    expect(await stored()).toHaveLength(2);

    const created = await request(app())
      .post(`/api/trips/${T}/expenses`)
      .set(as("mint"))
      .send({ title: "ใหม่", category: "food", payerId: `${T}:mint`, method: "cash", amount: 100, splitMode: "equal", shares: [{ memberId: `${T}:mint` }], date: "2026-12-13", note: "โน้ต" });
    expect(created.body.photos).toEqual([]);
    expect(created.body.note).toBe("โน้ต");
    expect(JSON.stringify([list.body, one.body, patch.body])).not.toContain("fileKey");
  });

  it("the signed URL serves the bytes; tampered, expired and swapped signatures are 403", async () => {
    const a = await up(groupUrl(), "mint", JPEG);
    const b = await up(groupUrl(), "mint", PNG);
    const file = await request(app()).get(pathOf(a.body.url)).responseType("blob");
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("image/jpeg");
    expect(Buffer.isBuffer(file.body) && file.body.equals(JPEG)).toBe(true);
    expect((await request(app()).get(pathOf(a.body.url).replace(/sig=[^&]+/, "sig=bad"))).status).toBe(403);
    expect((await request(app()).get(pathOf(a.body.url).replace(/exp=\d+/, "exp=1"))).status).toBe(403);
    const swapped = pathOf(b.body.url).replace(/sig=[^&]+/, `sig=${new URL(a.body.url).searchParams.get("sig")}`);
    expect((await request(app()).get(swapped)).status).toBe(403);
  });

  it("DELETE: creator or owner only; 204 removes the file, no Activity; unknown photo is 404 photo_not_found", async () => {
    const mine = await up(groupUrl(), "mint", JPEG);
    const key = (await stored())[0]!.fileKey;
    expect(await readStoredFile(key)).not.toBeNull();
    const before = await activityCount();
    const url = `${groupUrl()}/${mine.body.id}`;
    expect((await request(app()).delete(url).set(as("beam"))).status).toBe(403);
    expect((await request(app()).delete(url).set(as("n"))).status).toBe(403);
    expect(await stored()).toHaveLength(1);
    expect((await request(app()).delete(url).set(as("mint"))).status).toBe(204);
    expect(await stored()).toHaveLength(0);
    expect(await readStoredFile(key)).toBeNull();
    expect(await activityCount()).toBe(before);
    const again = await request(app()).delete(url).set(as("act"));
    expect(again.status).toBe(404);
    expect(again.body.error.code).toBe("photo_not_found");

    const other = await up(groupUrl(), "act", PNG);
    expect((await request(app()).delete(`${groupUrl()}/${other.body.id}`).set(as("act"))).status).toBe(204);
  });

  it("deleting the Expense removes its photo files", async () => {
    await up(groupUrl(), "mint", JPEG);
    const key = (await stored())[0]!.fileKey;
    expect((await request(app()).delete(`/api/trips/${T}/expenses/${E}`).set(as("mint"))).status).toBe(204);
    expect(await readStoredFile(key)).toBeNull();
  });
});

describe("Personal Expense photos", () => {
  it("owner of the record uploads (any role, even a viewer): 201, no Activity", async () => {
    const before = await activityCount();
    const res = await up(personalUrl(personalId), "mint", JPEG);
    expect(res.status).toBe(201);
    expect(res.body.url).toContain(`/api/files/personal-expenses/${personalId}/photos/`);
    expect((await storedPersonal(personalId))[0]!.fileKey).toBe(`${T}/personal-expenses/${personalId}/${res.body.id}`);
    expect(await activityCount()).toBe(before);

    const viewerRec = await request(app())
      .post(`/api/trips/${T}/personal-expenses`)
      .set(as("n"))
      .send({ title: "x", category: "food", amount: 100, method: "cash", date: "2026-12-13" });
    expect((await up(personalUrl(viewerRec.body.id), "n", PNG)).status).toBe(201);
  });

  it("anyone else (even the trip owner) gets 404 for upload and delete", async () => {
    const mine = await up(personalUrl(personalId), "mint", JPEG);
    expect((await up(personalUrl(personalId), "act", JPEG)).status).toBe(404);
    expect((await request(app()).delete(`${personalUrl(personalId)}/${mine.body.id}`).set(as("act"))).status).toBe(404);
    expect(await storedPersonal(personalId)).toHaveLength(1);
  });

  it("B44/B45/B46 carry photos; the list is private; PATCH keeps them", async () => {
    const a = await up(personalUrl(personalId), "mint", JPEG);
    const list = await request(app()).get(`/api/trips/${T}/personal-expenses`).set(as("mint"));
    expect(list.body.find((e: { id: string }) => e.id === personalId).photos.map((p: { id: string }) => p.id)).toEqual([a.body.id]);
    const patch = await request(app()).patch(`/api/trips/${T}/personal-expenses/${personalId}`).set(as("mint")).send({ title: "ใหม่" });
    expect(patch.body.photos).toHaveLength(1);
    const created = await request(app())
      .post(`/api/trips/${T}/personal-expenses`)
      .set(as("mint"))
      .send({ title: "y", category: "food", amount: 100, method: "cash", date: "2026-12-13" });
    expect(created.body.photos).toEqual([]);
    expect(JSON.stringify([list.body, patch.body])).not.toContain("fileKey");
  });

  it("validation, cap and delete behave like group photos", async () => {
    expect((await up(personalUrl(personalId), "mint", PDF)).status).toBe(400);
    const photos: ExpensePhotoDoc[] = Array.from({ length: 10 }, (_, i) => ({
      _id: `ph${i}`, fileKey: `${T}/personal-expenses/${personalId}/ph${i}`, mime: "image/jpeg", size: 1, uploadedBy: `${T}:mint`, createdAt: new Date(),
    }));
    await collections.personalExpenses().updateOne({ _id: personalId }, { $set: { photos } });
    const full = await up(personalUrl(personalId), "mint", JPEG);
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe("photo_limit");
    expect((await request(app()).delete(`${personalUrl(personalId)}/ph0`).set(as("mint"))).status).toBe(204);
    expect(await storedPersonal(personalId)).toHaveLength(9);
    const missing = await request(app()).delete(`${personalUrl(personalId)}/nope`).set(as("mint"));
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("photo_not_found");
  });

  it("a signature made for an Expense photo cannot open a Personal Expense photo path (and the reverse)", async () => {
    const personal = await up(personalUrl(personalId), "mint", JPEG);
    const file = await request(app()).get(pathOf(personal.body.url)).responseType("blob");
    expect(file.status).toBe(200);
    expect(Buffer.isBuffer(file.body) && file.body.equals(JPEG)).toBe(true);

    // Same id on both paths, signature taken from the other kind.
    const group = await up(groupUrl(), "mint", PNG);
    const sigOf = (url: string) => new URL(url).search;
    expect((await request(app()).get(`/api/files/personal-expenses/${personalId}/photos/${personal.body.id}${sigOf(group.body.url)}`)).status).toBe(403);
    expect((await request(app()).get(`/api/files/expenses/${E}/photos/${group.body.id}${sigOf(personal.body.url)}`)).status).toBe(403);
    // Expense id used on the personal path with its own (expense) signature
    expect((await request(app()).get(pathOf(group.body.url).replace("/expenses/", "/personal-expenses/"))).status).toBe(403);
  });

  it("deleting the record, removing the Member, or deleting the Trip removes the photo files", async () => {
    const a = await up(personalUrl(personalId), "mint", JPEG);
    const keyA = (await storedPersonal(personalId))[0]!.fileKey;
    expect((await request(app()).delete(`/api/trips/${T}/personal-expenses/${personalId}`).set(as("mint"))).status).toBe(204);
    expect(await readStoredFile(keyA)).toBeNull();
    expect(a.status).toBe(201);

    await up(groupUrl(), "mint", PNG);
    const rec = await request(app())
      .post(`/api/trips/${T}/personal-expenses`)
      .set(as("act"))
      .send({ title: "z", category: "food", amount: 100, method: "cash", date: "2026-12-13" });
    await up(personalUrl(rec.body.id), "act", JPEG);
    const keys = [(await stored())[0]!.fileKey, (await storedPersonal(rec.body.id))[0]!.fileKey];
    for (const k of keys) expect(await readStoredFile(k)).not.toBeNull();
    expect((await request(app()).delete(`/api/trips/${T}`).set(as("act"))).status).toBe(204);
    for (const k of keys) expect(await readStoredFile(k)).toBeNull();
  });

  it("hard-removing a Member removes the photo files of their Personal Expenses", async () => {
    const rec = await request(app())
      .post(`/api/trips/${T}/personal-expenses`)
      .set(as("n"))
      .send({ title: "x", category: "food", amount: 100, method: "cash", date: "2026-12-13" });
    await up(personalUrl(rec.body.id), "n", JPEG);
    const key = (await storedPersonal(rec.body.id))[0]!.fileKey;
    expect((await request(app()).delete(`/api/trips/${T}/members/${T}:n`).set(as("act"))).status).toBe(204);
    expect(await collections.personalExpenses().findOne({ _id: rec.body.id })).toBeNull();
    expect(await readStoredFile(key)).toBeNull();
  });
});

/**
 * QA: upload racing with DELETE of the same Expense (API.md B31, B31a: "Deleting an Expense deletes the photo files").
 * Own file because the upload limiter is 30 per User per file. The race is timing dependent: the test retries until
 * the interleaving "upload answered 201 and the Expense delete answered 204" happens (about 1 in 10 on a laptop) and
 * then asserts that no file is left behind. If the interleaving never happens the test passes without proving anything.
 */
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { collections } from "../db/collections.js";
import { readStoredFile } from "../storage/files.js";
import { as, testConfig, useTestDb } from "../test/helpers.js";
import { T } from "./qa-helpers.js";

const t = useTestDb();
const app = () => createApp(testConfig);
const E = "e-ramen";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);

beforeEach(() => t.reseed());

describe("Expense delete racing with a photo upload", () => {
  // BUG-1
  it("when both succeed, the uploaded photo's file is not left orphaned on disk", async () => {
    const orphans: string[] = [];
    for (let i = 0; i < 24; i++) {
      await t.reseed();
      const user = i % 2 === 0 ? "act" : "mint";
      const [up, del] = await Promise.all([
        request(app()).post(`/api/trips/${T}/expenses/${E}/photos`).set(as(user)).attach("file", JPEG, "p.jpg"),
        request(app()).delete(`/api/trips/${T}/expenses/${E}`).set(as(user)),
      ]);
      if (up.status === 201 && del.status === 204) {
        expect(await collections.expenses().findOne({ _id: E })).toBeNull();
        if ((await readStoredFile(`${T}/expenses/${E}/${up.body.id}`)) !== null) orphans.push(up.body.id);
      }
    }
    expect(orphans).toEqual([]);
  }, 60_000);
});

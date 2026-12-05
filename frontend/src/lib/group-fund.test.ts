import { describe, expect, it } from "vitest";
import type { GroupFund } from "@/lib/api/types";
import { balanceHeadline, closingPreview, effectLabel, isStaleGroupFundError, isUnused, lackOf, memberLines, overspendWarning } from "./group-fund";

const fund = (over: Partial<GroupFund> = {}): GroupFund => ({
  id: "g",
  tripId: "t",
  holderId: "a",
  status: "open",
  contributions: [],
  createdBy: "a",
  createdAt: "2026-12-01T00:00:00.000Z",
  contributed: 0,
  spent: 0,
  balance: 0,
  canReopen: false,
  rows: [],
  ...over,
});
const row = (memberId: string, contributed: number, share = 0, settlementEffect = contributed - share) => ({
  memberId,
  contributed,
  share,
  position: contributed - share,
  settlementEffect,
});

describe("lackOf / memberLines", () => {
  it("is what is still missing to the target, never below 0", () => {
    expect(lackOf(300_000, 200_000)).toBe(100_000);
    expect(lackOf(300_000, 300_000)).toBe(0);
    expect(lackOf(300_000, 450_000)).toBe(0);
    expect(lackOf(300_000, 0)).toBe(300_000);
  });

  it("is null without a target (the page then shows only what was put in)", () => {
    expect(lackOf(undefined, 200_000)).toBeNull();
  });

  it("gives every row its lack and marks the Holder", () => {
    const lines = memberLines(fund({ targetPerMember: 300_000, rows: [row("a", 300_000), row("b", 100_000), row("c", 0)] }));
    expect(lines.map((l) => [l.memberId, l.isHolder, l.lack])).toEqual([
      ["a", true, 0],
      ["b", false, 200_000],
      ["c", false, 300_000],
    ]);
    expect(memberLines(fund({ rows: [row("a", 5)] }))[0]!.lack).toBeNull();
    // A removed Member shows what they put in, never what they lack.
    const withRemoved = memberLines(fund({ targetPerMember: 100_000, rows: [row("e", 90_000), row("a", 0)] }), new Set(["e"]));
    expect(withRemoved.map((l) => l.lack)).toEqual([null, 100_000]);
  });
});

describe("overspendWarning", () => {
  it("is null when the fund covers the Expense", () => {
    expect(overspendWarning(200_000, 200_000)).toBeNull();
    expect(overspendWarning(200_000, 100_000)).toBeNull();
  });

  it("says what is left and what is short", () => {
    const w = overspendWarning(50_000, 80_000)!;
    expect([w.available, w.short]).toEqual([50_000, 30_000]);
    expect(w.text).toBe("เงินในกองเหลือ ฿500 ขาด ฿300 คนถือกองออกให้ก่อน");
  });

  it("an empty fund is short by the whole amount", () => {
    expect(overspendWarning(0, 80_000)!.short).toBe(80_000);
  });

  it("when editing, adds the Expense's old amount back first", () => {
    // ฿500 left, the Expense already took ฿800: raising it to ฿900 needs only ฿100 more than the ฿1,300 it can have.
    expect(overspendWarning(50_000, 90_000, 80_000)).toBeNull();
    expect(overspendWarning(50_000, 140_000, 80_000)!.short).toBe(10_000);
    // Without the add-back the same edit would wrongly warn.
    expect(overspendWarning(50_000, 90_000)).not.toBeNull();
  });

  it("an already negative fund warns about the whole new amount", () => {
    const w = overspendWarning(-30_000, 20_000)!;
    expect(w.short).toBe(20_000);
    expect(w.text).toBe("กองติดลบ ฿300 อยู่แล้ว ขาดอีก ฿200 คนถือกองออกให้ก่อน");
  });

  it("ignores an empty or invalid amount", () => {
    expect(overspendWarning(0, 0)).toBeNull();
    expect(overspendWarning(0, -5)).toBeNull();
    expect(overspendWarning(0, 1.5)).toBeNull();
  });
});

describe("closingPreview", () => {
  const names: Record<string, string> = { a: "Act", b: "Mint", c: "Beam", d: "Ploy" };
  it("lists who gets money back and who has to return it (leftover case)", () => {
    const rows = [row("a", 300_000, 250_000, -150_000), row("b", 300_000, 250_000, 50_000), row("c", 300_000, 250_000, 50_000), row("d", 300_000, 250_000, 50_000)];
    const lines = closingPreview({ rows }, (id) => names[id]);
    expect(lines.map((l) => l.text)).toEqual(["Mint ได้คืน ฿500", "Beam ได้คืน ฿500", "Ploy ได้คืน ฿500", "Act ต้องคืน ฿1,500"]);
    expect(lines.reduce((s, l) => s + l.effect, 0)).toBe(0);
  });

  it("leaves out people at 0 and names a removed Member 'สมาชิก'", () => {
    const lines = closingPreview({ rows: [row("a", 0, 0, 0), row("z", 100, 0, 100), row("b", 0, 100, -100)] }, (id) => names[id]);
    expect(lines.map((l) => l.text)).toEqual(["สมาชิก ได้คืน ฿1", "Mint ต้องคืน ฿1"]);
  });
});

describe("headline and labels", () => {
  it("reads 'เหลือในกอง' when not negative and the Holder advancing when negative", () => {
    expect(balanceHeadline(200_000, "Act")).toMatchObject({ label: "เหลือในกอง", negative: false });
    expect(balanceHeadline(-30_000, "Act")).toMatchObject({ label: "กองติดลบ ฿300 · Act ออกให้ก่อน", negative: true });
  });

  it("labels a closed result", () => {
    expect(effectLabel(50_000)).toBe("ได้คืน ฿500");
    expect(effectLabel(-150_000)).toBe("ต้องคืน ฿1,500");
    expect(effectLabel(0)).toBe("พอดี");
  });

  it("is unused only with no contribution and no Fund Expense", () => {
    expect(isUnused(fund())).toBe(true);
    expect(isUnused(fund({ spent: 100 }))).toBe(false);
    expect(isUnused(fund({ contributions: [{ id: "c", memberId: "a", amount: 1, recordedBy: "a", createdAt: "x" }] }))).toBe(false);
  });

  it("treats closed/open/in-use refusals as a stale page", () => {
    expect(isStaleGroupFundError("group_fund_closed")).toBe(true);
    expect(isStaleGroupFundError("unknown_member")).toBe(false);
  });
});

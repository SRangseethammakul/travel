import { describe, expect, it } from "vitest";
import { checkExpenseDraft, defaultExpenseDate, groupFundBody, type ExpenseDraft } from "./expense-draft";

const trip = { startDate: "2026-12-12", endDate: "2026-12-15" };
const members = ["act", "mint", "beam", "ploy"];

const base: ExpenseDraft = {
  title: " ยากินิคุหลังสถานี ",
  category: "food",
  payerId: "act",
  method: "promptpay",
  date: "2026-12-14",
  amount: 480_000,
  splitMode: "amount",
  participantIds: members,
  amounts: { act: 120_000, mint: 90_000, beam: 135_000, ploy: 135_000 },
};

describe("checkExpenseDraft", () => {
  it("accepts the AddExpense mockup example (฿4,800 split by amount)", () => {
    const r = checkExpenseDraft(base, members, trip);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.title).toBe("ยากินิคุหลังสถานี");
      expect(r.shares.map((s) => s.amount)).toEqual([120_000, 90_000, 135_000, 135_000]);
    }
  });

  it("trims the note and leaves it out when blank", () => {
    const withNote = checkExpenseDraft({ ...base, note: "  ซื้อฝากที่บ้าน " }, members, trip);
    expect(withNote.ok && withNote.note).toBe("ซื้อฝากที่บ้าน");
    const blank = checkExpenseDraft({ ...base, note: "   " }, members, trip);
    expect(blank.ok && blank.note).toBeUndefined();
  });

  it("rejects a note over 2000 characters", () => {
    expect(checkExpenseDraft({ ...base, note: "x".repeat(2001) }, members, trip)).toEqual({ ok: false, error: "โน้ตยาวได้ไม่เกิน 2000 ตัวอักษร" });
  });

  it("rejects amounts that do not add up exactly", () => {
    const r = checkExpenseDraft({ ...base, amounts: { ...base.amounts, act: 119_999 } }, members, trip);
    expect(r).toEqual({ ok: false, error: "ยอดที่แบ่งยังไม่ตรงกับจำนวนเงิน" });
  });

  it("recomputes equal splits with the remainder on the payer", () => {
    const r = checkExpenseDraft({ ...base, splitMode: "equal", amount: 100_001, amounts: undefined, payerId: "mint" }, members, trip);
    expect(r.ok && r.shares.find((s) => s.memberId === "mint")?.amount).toBe(25_001);
  });

  it("keeps weights for shares mode", () => {
    const r = checkExpenseDraft({ ...base, splitMode: "shares", weights: { act: 2 }, amounts: undefined, amount: 500_000 }, members, trip);
    expect(r.ok && r.shares.map((s) => [s.amount, s.weight])).toEqual([
      [200_000, 2],
      [100_000, 1],
      [100_000, 1],
      [100_000, 1],
    ]);
  });

  it("rejects unknown members, empty title, dates outside the trip and a card name over 30 characters", () => {
    expect(checkExpenseDraft({ ...base, payerId: "kong" }, members, trip).ok).toBe(false);
    expect(checkExpenseDraft({ ...base, participantIds: ["act", "kong"] }, members, trip).ok).toBe(false);
    expect(checkExpenseDraft({ ...base, title: "  " }, members, trip).ok).toBe(false);
    expect(checkExpenseDraft({ ...base, date: "2026-12-16" }, members, trip).ok).toBe(false);
    expect(checkExpenseDraft({ ...base, method: "card", cardName: "x".repeat(31) }, members, trip).ok).toBe(false);
    expect(checkExpenseDraft({ ...base, amount: 0 }, members, trip).ok).toBe(false);
  });

  it("drops the card name for other payment methods", () => {
    const r = checkExpenseDraft({ ...base, method: "cash", cardName: "UOB" }, members, trip);
    expect(r.ok && r.cardName).toBeUndefined();
  });

  it("trims the card name and treats blank as none", () => {
    const named = checkExpenseDraft({ ...base, method: "card", cardName: "  UOB PRVI " }, members, trip);
    expect(named.ok && named.cardName).toBe("UOB PRVI");
    const blank = checkExpenseDraft({ ...base, method: "card", cardName: "   " }, members, trip);
    expect(blank.ok && blank.cardName).toBeUndefined();
  });
});

describe("defaultExpenseDate", () => {
  it("clamps today into the trip", () => {
    expect(defaultExpenseDate("2026-11-11", trip)).toBe("2026-12-12");
    expect(defaultExpenseDate("2026-12-13", trip)).toBe("2026-12-13");
    expect(defaultExpenseDate("2027-01-01", trip)).toBe("2026-12-15");
  });
});

describe("Fund Expenses (fromGroupFund)", () => {
  it("does not need a payer who is in the trip: the Holder may have left after the Group Fund closed", () => {
    const fund = { ...base, fromGroupFund: true, payerId: "gone" };
    expect(checkExpenseDraft(fund, members, trip).ok).toBe(true);
    expect(checkExpenseDraft({ ...fund, fromGroupFund: false }, members, trip)).toEqual({ ok: false, error: "เลือกคนจ่าย" });
  });

  it("puts the equal-split remainder on the Holder when they share it, else on the first sharer", () => {
    const fund: ExpenseDraft = { ...base, fromGroupFund: true, payerId: "beam", splitMode: "equal", amount: 100_001, amounts: undefined };
    const r = checkExpenseDraft(fund, members, trip);
    expect(r.ok && r.shares.find((s) => s.memberId === "beam")?.amount).toBe(25_001);
    const out = checkExpenseDraft({ ...fund, participantIds: ["act", "mint", "ploy"] }, members, trip);
    expect(out.ok && out.shares.map((s) => s.amount)).toEqual([33_335, 33_333, 33_333]);
  });
});

describe("groupFundBody", () => {
  it("create sends fromGroupFund only when it is on", () => {
    expect(groupFundBody({ fromGroupFund: true }, false)).toEqual({ fromGroupFund: true });
    expect(groupFundBody({ fromGroupFund: false }, false)).toEqual({});
    expect(groupFundBody({}, false)).toEqual({});
  });

  it("PATCH always sends it, true or false, so switching back to a Member works", () => {
    expect(groupFundBody({ fromGroupFund: true }, true)).toEqual({ fromGroupFund: true });
    expect(groupFundBody({ fromGroupFund: false }, true)).toEqual({ fromGroupFund: false });
    expect(groupFundBody({}, true)).toEqual({ fromGroupFund: false });
  });
});

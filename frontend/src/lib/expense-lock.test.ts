import { describe, expect, it } from "vitest";
import { expenseFormInitial } from "@/components/expenses/form-initial";
import type { Expense, Member } from "@/lib/api/types";
import { joinNames, lockedDeleteNote, lockedEditNotice, lockedMemberNames, memberFigure } from "./expense-lock";
import { computeSplit } from "./money/split";

const m = (id: string, status?: Member["status"]): Member => ({
  id,
  tripId: "t",
  userId: null,
  displayName: `ชื่อ ${id}`,
  role: "editor",
  color: "teal",
  ...(status ? { status } : {}),
});

const members = [m("a"), m("b"), m("e", "removed"), m("f", "removed")];

describe("memberFigure / lockedMemberNames", () => {
  it("is paid minus share", () => {
    const ex = { payerId: "a", amount: 1000, shares: [{ memberId: "a", amount: 500 }, { memberId: "e", amount: 500 }] };
    expect(memberFigure(ex, "a")).toBe(500);
    expect(memberFigure(ex, "e")).toBe(-500);
    expect(memberFigure(ex, "zzz")).toBe(0);
  });

  it("lists only removed Members with a non-zero figure", () => {
    const ex = {
      payerId: "a",
      amount: 1000,
      shares: [{ memberId: "a", amount: 500 }, { memberId: "e", amount: 500 }, { memberId: "f", amount: 0 }],
    };
    expect(lockedMemberNames(ex, members)).toEqual(["ชื่อ e"]);
  });

  it("counts a removed payer who paid for others, and a removed payer who paid for themselves only as 0", () => {
    expect(lockedMemberNames({ payerId: "e", amount: 900, shares: [{ memberId: "a", amount: 900 }] }, members)).toEqual(["ชื่อ e"]);
    expect(lockedMemberNames({ payerId: "e", amount: 900, shares: [{ memberId: "e", amount: 900 }] }, members)).toEqual([]);
  });

  it("is empty when nobody removed is named", () => {
    expect(lockedMemberNames({ payerId: "a", amount: 100, shares: [{ memberId: "a", amount: 50 }, { memberId: "b", amount: 50 }] }, members)).toEqual([]);
  });
});

describe("notice wording", () => {
  it("joins names", () => {
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A และB");
    expect(joinNames(["A", "B", "C"])).toBe("A, B และC");
  });
  it("is null with nobody locked", () => {
    expect(lockedEditNotice([])).toBeNull();
    expect(lockedDeleteNote([])).toBeNull();
  });
  it("names one or several", () => {
    expect(lockedEditNotice(["มิ้นท์"])).toBe("มิ้นท์ ออกจากทริปแล้ว เปลี่ยนยอดของ มิ้นท์ ไม่ได้ แก้ชื่อ โน้ต และรูปได้ตามปกติ");
    expect(lockedEditNotice(["A", "B"])).toContain("เปลี่ยนยอดของทุกคนที่ออก ไม่ได้");
  });
});

/** Rebuild what the edit form sends for a title-only edit and check the split is exactly the stored one. */
function resend(expense: Expense) {
  const init = expenseFormInitial(expense, { me: m("a"), members, defaultDate: expense.date });
  const payerId = expense.fromGroupFund ? expense.payerId : init.payerId;
  return computeSplit({
    mode: init.splitMode,
    total: init.amount,
    payerId,
    participantIds: init.participantIds,
    amounts: init.amounts,
    weights: init.weights,
  });
}

const base = { id: "x", tripId: "t", title: "t", category: "food", method: "cash", date: "2026-01-01", photos: [] } as unknown as Expense;

describe("a title-only edit resends the stored split", () => {
  it("equal with leftover satang goes to the payer, removed Member keeps their share", () => {
    const ex = { ...base, payerId: "a", amount: 1000, splitMode: "equal", shares: [{ memberId: "a", amount: 334 }, { memberId: "e", amount: 333 }, { memberId: "b", amount: 333 }] } as Expense;
    const r = resend(ex);
    expect(r.balanced).toBe(true);
    expect(Object.fromEntries(r.shares.map((s) => [s.memberId, s.amount]))).toEqual({ a: 334, e: 333, b: 333 });
  });
  it("equal when the removed Member is the payer", () => {
    const ex = { ...base, payerId: "e", amount: 1000, splitMode: "equal", shares: [{ memberId: "e", amount: 334 }, { memberId: "a", amount: 333 }, { memberId: "b", amount: 333 }] } as Expense;
    expect(Object.fromEntries(resend(ex).shares.map((s) => [s.memberId, s.amount]))).toEqual({ e: 334, a: 333, b: 333 });
  });
  it("exact amounts", () => {
    const ex = { ...base, payerId: "a", amount: 1000, splitMode: "amount", shares: [{ memberId: "a", amount: 100 }, { memberId: "e", amount: 650 }, { memberId: "b", amount: 250 }] } as Expense;
    expect(Object.fromEntries(resend(ex).shares.map((s) => [s.memberId, s.amount]))).toEqual({ a: 100, e: 650, b: 250 });
  });
  it("shares (weights)", () => {
    const ex = { ...base, payerId: "a", amount: 1000, splitMode: "shares", shares: [{ memberId: "a", amount: 500, weight: 3 }, { memberId: "e", amount: 334, weight: 2 }, { memberId: "b", amount: 166, weight: 1 }] } as Expense;
    const r = resend(ex);
    expect(r.balanced).toBe(true);
    expect(r.shares.map((s) => s.weight)).toEqual([3, 2, 1]);
  });
});

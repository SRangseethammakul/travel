import { describe, expect, it } from "vitest";
import { everyoneSettled, tripCardStatus } from "./trips";

const past = { startDate: "2026-06-10", endDate: "2026-06-14" };
const today = "2026-12-04";

describe("tripCardStatus on a past trip", () => {
  it("is เคลียร์ครบแล้ว only when everyone is at 0 and no Group Fund is open", () => {
    expect(tripCardStatus(today, past, 0, true, false).badge).toBe("เคลียร์ครบแล้ว");
  });

  it("never says เคลียร์ครบแล้ว while the Group Fund is open", () => {
    expect(tripCardStatus(today, past, 0, true, true).badge).toBe("ยังไม่ปิดกองกลาง");
    expect(tripCardStatus(today, past, 0, false, true).badge).toBe("ยังไม่ปิดกองกลาง");
  });

  it("still shows what I owe or am owed first", () => {
    expect(tripCardStatus(today, past, -100, false, true).badge).toBe("ค้างชำระ");
    expect(tripCardStatus(today, past, 100, false, true).badge).toBe("รอรับคืน");
  });

  it("says ฉันเคลียร์แล้ว when only others are left", () => {
    expect(tripCardStatus(today, past, 0, false, false).badge).toBe("ฉันเคลียร์แล้ว");
  });
});

describe("everyoneSettled", () => {
  const expense = { payerId: "a", amount: 20000, shares: [{ memberId: "a", amount: 10000 }, { memberId: "e", amount: 10000 }] };
  const back = { payerId: "e", amount: 20000, shares: [{ memberId: "a", amount: 10000 }, { memberId: "e", amount: 10000 }] };

  it("is true when every Net Balance is 0, counting a removed Member's Share", () => {
    expect(everyoneSettled(["a", "e"], [expense, back], [], null)).toBe(true);
  });

  it("is false while a sent Settlement waits for its receiver, even at 0", () => {
    const sent = { fromId: "e", toId: "a", amount: 100, status: "sent" as const };
    expect(everyoneSettled(["a", "e"], [expense, back], [sent], null)).toBe(false);
    // Once confirmed, only the money decides: e owes a ฿100 here, and the confirmed ฿100 clears it.
    const owes = { payerId: "a", amount: 20000, shares: [{ memberId: "a", amount: 10000 }, { memberId: "e", amount: 10000 }] };
    expect(everyoneSettled(["a", "e"], [owes], [{ fromId: "e", toId: "a", amount: 10000, status: "sent" }], null)).toBe(false);
    expect(everyoneSettled(["a", "e"], [owes], [{ fromId: "e", toId: "a", amount: 10000, status: "confirmed" }], null)).toBe(true);
  });

  it("is false while someone is owed", () => {
    expect(everyoneSettled(["a", "e"], [expense], [], null)).toBe(false);
  });

  it("fails safe to not settled instead of throwing when a Member id is missing", () => {
    expect(() => everyoneSettled(["a"], [expense], [], null)).not.toThrow();
    expect(everyoneSettled(["a"], [expense], [], null)).toBe(false);
  });
});

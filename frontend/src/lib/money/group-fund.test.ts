import { describe, expect, it } from "vitest";
import { netBalances, outstandingBalances, totalSpent, type BalanceExpense } from "./balance";
import { groupFundFigures, type BalanceGroupFund } from "./group-fund";
import { tokyoExpenses, tokyoMembers, tokyoSettlements } from "./fixtures";

// docs/group-fund.md "Test numbers": A, B, C, D put in ฿3,000 each, A is the Holder, equal split.
const M = ["a", "b", "c", "d"] as const;
const put = (status: "open" | "closed", each = 300_000): BalanceGroupFund => ({
  holderId: "a",
  status,
  contributions: M.map((memberId) => ({ memberId, amount: each })),
});
/** A Fund Expense split in `ids`: Shares are exact (callers pass amounts that divide), `payerId` is the Holder. */
const fundExpense = (amount: number, ids: readonly string[] = M): BalanceExpense => ({
  payerId: "a",
  amount,
  fromGroupFund: true,
  shares: ids.map((memberId) => ({ memberId, amount: amount / ids.length })),
});
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

describe("groupFundFigures", () => {
  it("leftover: ฿10,000 spent of ฿12,000 → balance ฿2,000, position +฿500 each, A's effect −฿1,500", () => {
    const f = groupFundFigures(put("closed"), [fundExpense(1_000_000)]);
    expect([f.contributed, f.spent, f.balance]).toEqual([1_200_000, 1_000_000, 200_000]);
    const rows = Object.fromEntries(f.rows.map((r) => [r.memberId, r]));
    for (const id of M) expect(rows[id]!.position).toBe(50_000);
    expect(rows.a!.settlementEffect).toBe(-150_000);
    for (const id of ["b", "c", "d"]) expect(rows[id]!.settlementEffect).toBe(50_000);
    expect(f.rows.reduce((s, r) => s + r.settlementEffect, 0)).toBe(0);
  });

  it("short: ฿13,200 spent of ฿12,000 → balance −฿1,200, position −฿300 each, A's effect +฿900", () => {
    const f = groupFundFigures(put("closed"), [fundExpense(1_320_000)]);
    expect(f.balance).toBe(-120_000);
    const rows = Object.fromEntries(f.rows.map((r) => [r.memberId, r]));
    for (const id of M) expect(rows[id]!.position).toBe(-30_000);
    expect(rows.a!.settlementEffect).toBe(90_000);
    for (const id of ["b", "c", "d"]) expect(rows[id]!.settlementEffect).toBe(-30_000);
    expect(f.rows.reduce((s, r) => s + r.settlementEffect, 0)).toBe(0);
  });

  it("ignores Expenses that are not from the Group Fund", () => {
    const normal: BalanceExpense = { payerId: "b", amount: 40_000, shares: M.map((memberId) => ({ memberId, amount: 10_000 })) };
    const f = groupFundFigures(put("open"), [normal]);
    expect([f.spent, f.balance]).toEqual([0, 1_200_000]);
  });

  it("an uneven split, a sharer who never contributed and a satang remainder still sum to 0", () => {
    const fund: BalanceGroupFund = { holderId: "a", status: "closed", contributions: [{ memberId: "a", amount: 500_001 }, { memberId: "b", amount: 100_000 }] };
    const e: BalanceExpense = {
      payerId: "a",
      amount: 600_001,
      fromGroupFund: true,
      shares: [
        { memberId: "a", amount: 100_001 },
        { memberId: "b", amount: 300_000 },
        { memberId: "c", amount: 200_000 }, // never contributed
      ],
    };
    const f = groupFundFigures(fund, [e]);
    expect(f.balance).toBe(0);
    const rows = Object.fromEntries(f.rows.map((r) => [r.memberId, r]));
    expect([rows.a!.position, rows.b!.position, rows.c!.position]).toEqual([400_000, -200_000, -200_000]);
    expect(rows.c!.contributed).toBe(0);
    expect(f.rows.reduce((s, r) => s + r.settlementEffect, 0)).toBe(0);
  });

  it("lists the Holder even with no contribution and no Share", () => {
    const f = groupFundFigures({ holderId: "a", status: "open", contributions: [] }, []);
    expect(f.rows).toEqual([{ memberId: "a", contributed: 0, share: 0, position: 0, settlementEffect: 0 }]);
  });
});

describe("Fund Expenses in Net Balance", () => {
  it("credit each sharer with their own Share, never the Holder with the whole amount: Net Balance does not change", () => {
    const rows = netBalances(M, [fundExpense(1_000_000)]);
    for (const r of rows) expect([r.paid, r.share, r.net]).toEqual([250_000, 250_000, 0]);
  });

  it("count in the trip total", () => {
    expect(totalSpent([fundExpense(1_000_000)])).toBe(1_000_000);
  });

  it("a Fund Expense paid by a Holder who is not in the sharers does not credit the Holder", () => {
    const rows = Object.fromEntries(netBalances(M, [fundExpense(900_000, ["b", "c", "d"])]).map((r) => [r.memberId, r.net]));
    expect(rows).toEqual({ a: 0, b: 0, c: 0, d: 0 });
  });
});

describe("outstandingBalances with a Group Fund", () => {
  const spent = [fundExpense(1_000_000)];

  it("null or open: no effect on Outstanding", () => {
    expect(outstandingBalances(M, spent, [], null)).toEqual({ a: 0, b: 0, c: 0, d: 0 });
    expect(outstandingBalances(M, spent, [], put("open"))).toEqual({ a: 0, b: 0, c: 0, d: 0 });
  });

  it("closed, leftover: A −฿1,500, B C D +฿500", () => {
    const out = outstandingBalances(M, spent, [], put("closed"));
    expect(out).toEqual({ a: -150_000, b: 50_000, c: 50_000, d: 50_000 });
    expect(sum(out)).toBe(0);
  });

  it("closed, short: A +฿900, B C D −฿300", () => {
    const out = outstandingBalances(M, [fundExpense(1_320_000)], [], put("closed"));
    expect(out).toEqual({ a: 90_000, b: -30_000, c: -30_000, d: -30_000 });
    expect(sum(out)).toBe(0);
  });

  it("adds to a normal Expense: ฿400 paid by B (docs/group-fund.md 5.3–5.4) → A −฿1,600, B +฿800, C D +฿400", () => {
    const normal: BalanceExpense = { payerId: "b", amount: 40_000, shares: M.map((memberId) => ({ memberId, amount: 10_000 })) };
    const open = outstandingBalances(M, [...spent, normal], [], put("open"));
    expect(open).toEqual({ a: -10_000, b: 30_000, c: -10_000, d: -10_000 });
    const closed = outstandingBalances(M, [...spent, normal], [], put("closed"));
    expect(closed).toEqual({ a: -160_000, b: 80_000, c: 40_000, d: 40_000 });
    expect(sum(closed)).toBe(0);
  });

  it("a confirmed Settlement moves the closed result toward 0", () => {
    const out = outstandingBalances(M, spent, [{ fromId: "a", toId: "b", amount: 50_000, status: "confirmed" }], put("closed"));
    expect(out).toEqual({ a: -100_000, b: 0, c: 50_000, d: 50_000 });
  });

  it("refuses a Member who is not in the trip (same as the backend)", () => {
    const fund: BalanceGroupFund = { holderId: "a", status: "closed", contributions: [{ memberId: "z", amount: 100_000 }] };
    expect(() => outstandingBalances(["a", "b"], [], [], fund)).toThrow();
  });

  it("existing expectations are unchanged with groupFund = null", () => {
    expect(outstandingBalances(tokyoMembers, tokyoExpenses, tokyoSettlements, null)).toEqual({ act: 1095000, mint: 0, beam: -580000, ploy: -515000 });
  });
});

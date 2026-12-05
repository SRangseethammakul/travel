import { describe, expect, it } from "vitest";
import { netBalances, outstandingBalances, type BalanceExpense } from "./balance.js";
import { groupFundFigures, type BalanceGroupFund } from "./group-fund.js";
import { split } from "./split.js";
import { suggestTransfers } from "./settle.js";
import { tripBalances } from "./trip.js";

const ids = ["A", "B", "C", "D"];
const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

function groupFund(status: "open" | "closed", holderId = "A", amounts: Record<string, number> = { A: 300_000, B: 300_000, C: 300_000, D: 300_000 }): BalanceGroupFund {
  return { holderId, status, contributions: Object.entries(amounts).map(([memberId, amount]) => ({ memberId, amount })) };
}

/** A Fund Expense split equally between `who`; payerId is the Holder as the server stores it. */
function groupFundExpense(total: number, who = ids, payerId = "A") {
  const shares = split({ mode: "equal", total, payerId, shares: who.map((memberId) => ({ memberId })) });
  return { payerId, amount: total, fromGroupFund: true, shares };
}

const out = (k: BalanceGroupFund | null, e: BalanceExpense[], extra: Parameters<typeof outstandingBalances>[2] = []) =>
  outstandingBalances(ids, e, extra, k);

describe("groupFundFigures: test numbers", () => {
  it("leftover: spent 10,000 of 12,000", () => {
    const f = groupFundFigures(groupFund("closed"), [groupFundExpense(1_000_000)]);
    expect([f.contributed, f.spent, f.balance]).toEqual([1_200_000, 1_000_000, 200_000]);
    expect(Object.fromEntries(f.rows.map((r) => [r.memberId, r.position]))).toEqual({ A: 50_000, B: 50_000, C: 50_000, D: 50_000 });
    expect(Object.fromEntries(f.rows.map((r) => [r.memberId, r.settlementEffect]))).toEqual({ A: -150_000, B: 50_000, C: 50_000, D: 50_000 });
  });

  it("short: spent 13,200 of 12,000, balance negative", () => {
    const f = groupFundFigures(groupFund("closed"), [groupFundExpense(1_320_000)]);
    expect(f.balance).toBe(-120_000);
    expect(Object.fromEntries(f.rows.map((r) => [r.memberId, r.settlementEffect]))).toEqual({ A: 90_000, B: -30_000, C: -30_000, D: -30_000 });
  });
});

describe("outstanding with a Group Fund", () => {
  it("open Group Fund changes nothing; Fund Expenses leave Net Balance at 0", () => {
    const e = [groupFundExpense(1_000_000)];
    expect(out(groupFund("open"), e)).toEqual({ A: 0, B: 0, C: 0, D: 0 });
    expect(out(null, e)).toEqual({ A: 0, B: 0, C: 0, D: 0 });
    expect(netBalances(ids, e).map((r) => r.net)).toEqual([0, 0, 0, 0]);
  });

  it("closed, leftover: A −1,500, others +500; sums to 0", () => {
    const o = out(groupFund("closed"), [groupFundExpense(1_000_000)]);
    expect(o).toEqual({ A: -150_000, B: 50_000, C: 50_000, D: 50_000 });
    expect(sum(o)).toBe(0);
  });

  it("closed, short: A +900, others −300; transfers settle everyone", () => {
    const o = out(groupFund("closed"), [groupFundExpense(1_320_000)]);
    expect(o).toEqual({ A: 90_000, B: -30_000, C: -30_000, D: -30_000 });
    expect(suggestTransfers(o)).toHaveLength(3);
  });

  it("mixes with a normal Expense paid by B (400 split by 4)", () => {
    const normal = { payerId: "B", amount: 40_000, shares: split({ mode: "equal", total: 40_000, payerId: "B", shares: ids.map((memberId) => ({ memberId })) }) };
    const o = out(groupFund("closed"), [groupFundExpense(1_000_000), normal]);
    expect(o).toEqual({ A: -160_000, B: 80_000, C: 40_000, D: 40_000 });
    expect(sum(o)).toBe(0);
  });

  it("uneven split and a sharer who never contributed", () => {
    // A, B, C contributed 3,000; D did not. D shares in a 10,000 Expense (equal, 4 ways).
    const k = groupFund("closed", "A", { A: 300_000, B: 300_000, C: 300_000 });
    const e = [groupFundExpense(1_000_000)];
    const f = groupFundFigures(k, e);
    expect(f.balance).toBe(-100_000);
    const o = out(k, e);
    expect(o.D).toBe(-250_000); // position −2,500, not the Holder
    expect(sum(o)).toBe(0);
  });

  it("satang remainder goes to the Holder as payer; still sums to 0", () => {
    const e = [groupFundExpense(1_000_001)];
    expect(e[0]!.shares.reduce((s, x) => s + x.amount, 0)).toBe(1_000_001);
    const o = out(groupFund("closed"), e);
    expect(sum(o)).toBe(0);
    expect(Math.abs(o.B!)).toBeLessThan(50_001);
  });

  it("amount-mode split where only some members share", () => {
    const e = [{ payerId: "A", amount: 600_000, fromGroupFund: true, shares: [{ memberId: "B", amount: 400_000 }, { memberId: "C", amount: 200_000 }] }];
    const o = out(groupFund("closed"), e);
    expect(sum(o)).toBe(0);
    expect(o).toEqual({ A: -300_000, B: -100_000, C: 100_000, D: 300_000 });
  });

  it("closed Group Fund after confirmed Settlements keeps the sum at 0", () => {
    const o = out(groupFund("closed"), [groupFundExpense(1_320_000)], [{ fromId: "B", toId: "A", amount: 30_000, status: "confirmed" }]);
    expect(o).toEqual({ A: 60_000, B: 0, C: -30_000, D: -30_000 });
  });

  it("tolerates fromGroupFund with no Group Fund (race after B50)", () => {
    expect(out(null, [groupFundExpense(1_000_000)])).toEqual({ A: 0, B: 0, C: 0, D: 0 });
  });

  it("uses holderId, not payerId, when they differ (race after B49)", () => {
    const e = groupFundExpense(1_320_000, ids, "A");
    const o = out(groupFund("closed", "B"), [e]);
    expect(o).toEqual({ A: -30_000, B: 90_000, C: -30_000, D: -30_000 });
  });

  it("tripBalances passes the Group Fund through", () => {
    const b = tripBalances(ids, [groupFundExpense(1_000_000)], [], groupFund("closed"));
    expect(b.total).toBe(1_000_000);
    expect(b.rows.find((r) => r.memberId === "A")?.outstanding).toBe(-150_000);
    expect(b.rows.find((r) => r.memberId === "B")?.paid).toBe(250_000);
  });
});

import { describe, expect, it } from "vitest";
import { expenseFigure, refusedRemovedMember, type FigureExpense } from "./removed-member.js";

const sh = (a: number, b: number) => [{ memberId: "a", amount: a }, { memberId: "e", amount: b }];
const old: FigureExpense = { payerId: "e", amount: 400, shares: sh(200, 200) };
const settled = () => 0; // Outstanding 0 now

describe("expenseFigure", () => {
  it("paid minus own Share; 0 when not named or no Expense", () => {
    expect(expenseFigure(old, "e")).toBe(200);
    expect(expenseFigure(old, "a")).toBe(-200);
    expect(expenseFigure(old, "z")).toBe(0);
    expect(expenseFigure(null, "e")).toBe(0);
  });
});

describe("refusedRemovedMember", () => {
  const removed = ["e"];
  it("allows a change that leaves the removed figure alone", () => {
    expect(refusedRemovedMember(old, { ...old, amount: 400, title: "x" } as FigureExpense, removed, settled)).toBeNull();
    // payer a pays more but e (sharer) keeps the same Share
    const o: FigureExpense = { payerId: "a", amount: 400, shares: sh(200, 200) };
    expect(refusedRemovedMember(o, { ...o, amount: 600, shares: sh(400, 200) }, removed, settled)).toBeNull();
  });
  it("refuses a changed figure (payer or sharer)", () => {
    expect(refusedRemovedMember(old, { ...old, amount: 800, shares: sh(400, 400) }, removed, settled)).toEqual({ memberId: "e", reason: "figure" });
    const o: FigureExpense = { payerId: "a", amount: 400, shares: sh(200, 200) };
    expect(refusedRemovedMember(o, { ...o, shares: sh(300, 100) }, removed, settled)).toEqual({ memberId: "e", reason: "figure" });
  });
  it("delete is a change to figure 0", () => {
    expect(refusedRemovedMember(old, null, removed, settled)).toEqual({ memberId: "e", reason: "figure" });
    expect(refusedRemovedMember(old, null, [], settled)).toBeNull();
    expect(refusedRemovedMember({ payerId: "a", amount: 10, shares: [{ memberId: "a", amount: 10 }] }, null, removed, settled)).toBeNull();
  });
  it("repair: allowed when the resulting settlement is exactly 0, still refused if it ends elsewhere", () => {
    // e is +300 off after a bad edit; setting back 800 -> 400 changes figure by -200... here figure 600 -> 200, delta -400
    const bad: FigureExpense = { payerId: "e", amount: 800, shares: sh(300, 100) };
    const fixed: FigureExpense = { payerId: "e", amount: 400, shares: sh(200, 200) };
    expect(expenseFigure(bad, "e")).toBe(700);
    expect(refusedRemovedMember(bad, fixed, removed, () => 500)).toBeNull(); // 500 + (200 - 700) = 0
    expect(refusedRemovedMember(bad, fixed, removed, () => 400)).toEqual({ memberId: "e", reason: "figure" });
  });
  it("toggling fromGroupFund is refused when a removed Member has a figure before or after, even for a repair", () => {
    const onFund: FigureExpense = { ...old, fromGroupFund: true };
    expect(refusedRemovedMember(old, onFund, removed, () => 200 - 200 + 0)).toEqual({ memberId: "e", reason: "toggle" });
    const noFigure: FigureExpense = { payerId: "a", amount: 10, shares: [{ memberId: "a", amount: 10 }] };
    expect(refusedRemovedMember(noFigure, { ...noFigure, fromGroupFund: true }, removed, settled)).toBeNull();
  });
});

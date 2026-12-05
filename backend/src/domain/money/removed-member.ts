/** APP-29: an old Expense may not change the figures of a removed Member (docs/design/SPEC.md "ค่าใช้จ่ายและการหาร"). Pure; no I/O. */

export interface FigureExpense {
  payerId: string;
  amount: number;
  fromGroupFund?: boolean | undefined;
  shares: readonly { memberId: string; amount: number }[];
}

/**
 * What an Expense does to one Member's settlement figure: amount paid minus own Share. Also holds for a
 * Fund Expense, since `payerId` is the Holder and the Holder carries the fund's balance once it is closed.
 */
export function expenseFigure(e: FigureExpense | null, memberId: string): number {
  if (!e) return 0;
  const share = e.shares.find((s) => s.memberId === memberId)?.amount ?? 0;
  return (e.payerId === memberId ? e.amount : 0) - share;
}

export interface RemovedFigureRefusal {
  memberId: string;
  /** `toggle` = `fromGroupFund` changed while the Member has a figure; `figure` = their figure changed. */
  reason: "toggle" | "figure";
}

/**
 * Compares the old and the new version (`next` null = deleted) for the removed Members. Returns the first
 * removed Member the change must be refused for, or null when it is allowed. A figure change is still
 * allowed when it brings that Member's settlement to exactly 0 (repair of a trip already in the bad state):
 * `settlementOf(id)` must be their current Outstanding including the Group Fund position (as if the fund were closed).
 */
export function refusedRemovedMember(
  old: FigureExpense,
  next: FigureExpense | null,
  removedIds: readonly string[],
  settlementOf: (memberId: string) => number,
): RemovedFigureRefusal | null {
  const toggled = next !== null && (old.fromGroupFund === true) !== (next.fromGroupFund === true);
  for (const memberId of removedIds) {
    const before = expenseFigure(old, memberId);
    const after = expenseFigure(next, memberId);
    if (toggled && (before !== 0 || after !== 0)) return { memberId, reason: "toggle" };
    const delta = after - before;
    if (delta !== 0 && settlementOf(memberId) + delta !== 0) return { memberId, reason: "figure" };
  }
  return null;
}

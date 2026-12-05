/** Net Balance and Outstanding (CONTEXT.md). Computed on every request, never stored. */
import { groupFundFigures, type BalanceGroupFund } from "./group-fund.js";

export interface BalanceExpense {
  payerId: string;
  amount: number;
  /** Paid from the Group Fund: each sharer counts as having paid their own Share, `payerId` (the Holder) is not credited. */
  fromGroupFund?: boolean | undefined;
  shares: readonly { memberId: string; amount: number }[];
}

export interface BalanceSettlement {
  fromId: string;
  toId: string;
  amount: number;
  status: "pending" | "sent" | "confirmed";
}

export interface MemberBalance {
  memberId: string;
  paid: number;
  share: number;
  /** paid − share. Positive = owed money. Not affected by Settlements. */
  net: number;
}

export function netBalances(memberIds: readonly string[], expenses: readonly BalanceExpense[]): MemberBalance[] {
  const rows = new Map<string, MemberBalance>(memberIds.map((id) => [id, { memberId: id, paid: 0, share: 0, net: 0 }]));
  const row = (id: string) => {
    const r = rows.get(id);
    if (!r) throw new Error(`unknown member ${id}`);
    return r;
  };
  for (const e of expenses) {
    if (e.fromGroupFund) for (const s of e.shares) row(s.memberId).paid += s.amount;
    else row(e.payerId).paid += e.amount;
    for (const s of e.shares) row(s.memberId).share += s.amount;
  }
  for (const r of rows.values()) r.net = r.paid - r.share;
  return [...rows.values()];
}

/**
 * Net Balance after confirmed Settlements only (`sent` does not count yet), plus the settlement
 * effect of the Group Fund once it is closed. No Group Fund or an open one adds nothing.
 */
export function outstandingBalances(
  memberIds: readonly string[],
  expenses: readonly BalanceExpense[],
  settlements: readonly BalanceSettlement[],
  groupFund: BalanceGroupFund | null,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const b of netBalances(memberIds, expenses)) result[b.memberId] = b.net;
  if (groupFund?.status === "closed") {
    for (const r of groupFundFigures(groupFund, expenses).rows) {
      const current = result[r.memberId];
      if (current === undefined) throw new Error(`unknown member ${r.memberId}`);
      result[r.memberId] = current + r.settlementEffect;
    }
  }
  for (const s of settlements) {
    if (s.status !== "confirmed") continue;
    const from = result[s.fromId];
    const to = result[s.toId];
    if (from === undefined || to === undefined) throw new Error("settlement references unknown member");
    result[s.fromId] = from + s.amount;
    result[s.toId] = to - s.amount;
  }
  return result;
}

export function totalSpent(expenses: readonly { amount: number }[]): number {
  return expenses.reduce((sum, e) => sum + e.amount, 0);
}

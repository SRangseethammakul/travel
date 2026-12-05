import type { Satang } from "./format";
import { groupFundFigures, type BalanceGroupFund } from "./group-fund";

export interface BalanceExpense {
  /** For a Fund Expense this is only the Holder: nobody is credited with the whole amount. */
  payerId: string;
  amount: Satang;
  /** Paid from the Group Fund: each sharer counts as having paid their own Share. */
  fromGroupFund?: boolean | undefined;
  shares: readonly { memberId: string; amount: Satang }[];
}

export interface BalanceSettlement {
  fromId: string;
  toId: string;
  amount: Satang;
  status: "pending" | "sent" | "confirmed";
}

export interface MemberBalance {
  memberId: string;
  /** What the member paid for Expenses. */
  paid: Satang;
  /** Sum of the member's Shares. */
  share: Satang;
  /** paid − share. Positive = owed money. Not affected by Settlements. */
  net: Satang;
}

/** Net Balance per Member, computed from Expenses only (CONTEXT.md). */
export function netBalances(memberIds: readonly string[], expenses: readonly BalanceExpense[]): MemberBalance[] {
  const rows = new Map<string, MemberBalance>(
    memberIds.map((id) => [id, { memberId: id, paid: 0, share: 0, net: 0 }]),
  );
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
 * Outstanding per Member: Net Balance after confirmed Settlements.
 * A confirmed transfer from A to B moves A up and B down by the amount.
 * `pending` and `sent` Settlements do not count yet.
 * A closed Group Fund adds each Member's settlement effect; none or an open one adds nothing.
 * `groupFund` is required (pass `null`) so no caller can forget it.
 */
export function outstandingBalances(
  memberIds: readonly string[],
  expenses: readonly BalanceExpense[],
  settlements: readonly BalanceSettlement[],
  groupFund: BalanceGroupFund | null,
): Record<string, Satang> {
  const result: Record<string, Satang> = {};
  for (const b of netBalances(memberIds, expenses)) result[b.memberId] = b.net;
  if (groupFund?.status === "closed") {
    for (const r of groupFundFigures(groupFund, expenses).rows) {
      if (!(r.memberId in result)) throw new Error(`unknown member ${r.memberId}`);
      result[r.memberId] += r.settlementEffect;
    }
  }
  for (const s of settlements) {
    if (s.status !== "confirmed") continue;
    if (!(s.fromId in result) || !(s.toId in result)) throw new Error("settlement references unknown member");
    result[s.fromId] += s.amount;
    result[s.toId] -= s.amount;
  }
  return result;
}

export function totalSpent(expenses: readonly { amount: Satang }[]): Satang {
  return expenses.reduce((s, e) => s + e.amount, 0);
}

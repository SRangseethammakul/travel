/**
 * Group Fund balance, positions and settlement effects (CONTEXT.md, docs/group-fund.md "Money rules").
 * Same rules as backend/src/domain/money/group-fund.ts. Pure, integer satang, computed on every call.
 */
import type { Satang } from "./format";

/** The part of a Group Fund the money rules need. */
export interface BalanceGroupFund {
  holderId: string;
  status: "open" | "closed";
  contributions: readonly { memberId: string; amount: Satang }[];
}

export interface GroupFundExpense {
  amount: Satang;
  fromGroupFund?: boolean | undefined;
  shares: readonly { memberId: string; amount: Satang }[];
}

export interface GroupFundMoneyRow {
  memberId: string;
  contributed: Satang;
  /** Sum of the Member's Shares in Fund Expenses. */
  share: Satang;
  /** contributed − share. */
  position: Satang;
  /** position; for the Holder, position − balance. Effects sum to 0. */
  settlementEffect: Satang;
}

export interface GroupFundFigures {
  contributed: Satang;
  spent: Satang;
  /** contributed − spent. May be negative (the Holder advanced the difference). */
  balance: Satang;
  /** Everyone with a contribution or a Share, plus the Holder. */
  rows: GroupFundMoneyRow[];
}

/** Uses `groupFund.holderId`, never an Expense's `payerId` (for a Fund Expense that is only the Holder). */
export function groupFundFigures(groupFund: BalanceGroupFund, expenses: readonly GroupFundExpense[]): GroupFundFigures {
  const byMember = new Map<string, { contributed: Satang; share: Satang }>();
  const row = (id: string) => {
    let r = byMember.get(id);
    if (!r) byMember.set(id, (r = { contributed: 0, share: 0 }));
    return r;
  };
  row(groupFund.holderId);
  let contributed = 0;
  let spent = 0;
  for (const c of groupFund.contributions) {
    row(c.memberId).contributed += c.amount;
    contributed += c.amount;
  }
  for (const e of expenses) {
    if (!e.fromGroupFund) continue;
    spent += e.amount;
    for (const s of e.shares) row(s.memberId).share += s.amount;
  }
  const balance = contributed - spent;
  const rows = [...byMember].map(([memberId, r]) => {
    const position = r.contributed - r.share;
    return {
      memberId,
      contributed: r.contributed,
      share: r.share,
      position,
      settlementEffect: memberId === groupFund.holderId ? position - balance : position,
    };
  });
  return { contributed, spent, balance, rows };
}

/** Group Fund balance, positions and settlement effects (CONTEXT.md, docs/group-fund.md "Money rules"). Computed on every request, never stored. */

export interface BalanceGroupFund {
  holderId: string;
  status: "open" | "closed";
  contributions: readonly { memberId: string; amount: number }[];
}

export interface GroupFundExpense {
  amount: number;
  fromGroupFund?: boolean | undefined;
  shares: readonly { memberId: string; amount: number }[];
}

export interface GroupFundRow {
  memberId: string;
  contributed: number;
  /** Σ of the Member's Shares in Fund Expenses. */
  share: number;
  /** contributed − share. */
  position: number;
  /** position; for the Holder, position − Group Fund balance. Effects sum to 0. */
  settlementEffect: number;
}

export interface GroupFundFigures {
  contributed: number;
  spent: number;
  /** contributed − spent. May be negative (the Holder advanced the difference). */
  balance: number;
  /** Everyone with a contribution or a Share, plus the Holder. */
  rows: GroupFundRow[];
}

/** Uses `groupFund.holderId`, never an Expense's `payerId`. */
export function groupFundFigures(groupFund: BalanceGroupFund, expenses: readonly GroupFundExpense[]): GroupFundFigures {
  const byMember = new Map<string, { contributed: number; share: number }>();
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

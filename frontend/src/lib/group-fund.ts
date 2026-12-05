/**
 * Group Fund page and forms: pure helpers (money in satang).
 * The money rules live in lib/money/group-fund.ts; the backend decides every write.
 */
import type { GroupFund, GroupFundRow, ID } from "@/lib/api/types";
import { formatMoney, type Satang } from "@/lib/money/format";

/** What a Member still has to put in to reach the target; null when the Group Fund has no target. */
export function lackOf(targetPerMember: Satang | undefined, contributed: Satang): Satang | null {
  if (targetPerMember === undefined) return null;
  return Math.max(0, targetPerMember - contributed);
}

export interface GroupFundMemberLine {
  memberId: ID;
  isHolder: boolean;
  contributed: Satang;
  /** Sum of their Shares in Fund Expenses. */
  share: Satang;
  position: Satang;
  /** Still to put in; null when there is no target. */
  lack: Satang | null;
}

/**
 * One line per row of the Group Fund (every active Member first), with what each still lacks.
 * A removed Member (`removedIds`) never lacks anything: money can no longer be taken from them.
 */
export function memberLines(groupFund: Pick<GroupFund, "holderId" | "targetPerMember" | "rows">, removedIds: ReadonlySet<ID> = new Set()): GroupFundMemberLine[] {
  return groupFund.rows.map((r: GroupFundRow) => ({
    memberId: r.memberId,
    isHolder: r.memberId === groupFund.holderId,
    contributed: r.contributed,
    share: r.share,
    position: r.position,
    lack: removedIds.has(r.memberId) ? null : lackOf(groupFund.targetPerMember, r.contributed),
  }));
}

export interface OverspendWarning {
  /** What the Group Fund can still pay for this Expense (never below 0). */
  available: Satang;
  /** What the Holder has to advance. */
  short: Satang;
  text: string;
}

/**
 * Warning shown when an Expense paid from the Group Fund is bigger than what is left in it.
 * Saving is still allowed: the Holder advances the difference.
 * When editing an Expense that is already on the Group Fund, `oldAmount` (what it took from the
 * fund before) is added back first, otherwise the fund would be counted twice.
 * Returns null when the fund covers it.
 */
export function overspendWarning(balance: Satang, amount: Satang, oldAmount = 0): OverspendWarning | null {
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  const left = balance + oldAmount;
  const available = Math.max(0, left);
  const short = amount - available;
  if (short <= 0) return null;
  const text =
    left >= 0
      ? `เงินในกองเหลือ ${formatMoney(available)} ขาด ${formatMoney(short)} คนถือกองออกให้ก่อน`
      : `กองติดลบ ${formatMoney(-left)} อยู่แล้ว ขาดอีก ${formatMoney(short)} คนถือกองออกให้ก่อน`;
  return { available, short, text };
}

export interface ClosingLine {
  memberId: ID;
  /** The Member's name, or "สมาชิก" when they are no longer in the trip. */
  name: string;
  /** Positive = gets money back, negative = has to give it back. */
  effect: Satang;
  text: string;
}

/**
 * What closing the Group Fund does to each person (the settlement effects): "Mint ได้คืน ฿500",
 * "Act ต้องคืน ฿1,500". People at 0 are left out. They sum to 0.
 */
export function closingPreview(groupFund: Pick<GroupFund, "rows">, nameOf: (id: ID) => string | undefined): ClosingLine[] {
  return groupFund.rows
    .filter((r) => r.settlementEffect !== 0)
    .map((r) => {
      const name = nameOf(r.memberId) ?? "สมาชิก";
      const effect = r.settlementEffect;
      return { memberId: r.memberId, name, effect, text: `${name} ${effect > 0 ? "ได้คืน" : "ต้องคืน"} ${formatMoney(Math.abs(effect))}` };
    })
    .sort((a, b) => b.effect - a.effect);
}

/** The headline under "เหลือในกอง": the balance, or the Holder advancing the difference when it is negative. */
export function balanceHeadline(balance: Satang, holderName: string): { label: string; amount: Satang; negative: boolean } {
  if (balance < 0) return { label: `กองติดลบ ${formatMoney(-balance)} · ${holderName} ออกให้ก่อน`, amount: balance, negative: true };
  return { label: "เหลือในกอง", amount: balance, negative: false };
}

/** A closed Group Fund's result for one person: "ได้คืน ฿500" / "ต้องคืน ฿1,500" / "พอดี". */
export function effectLabel(effect: Satang): string {
  if (effect > 0) return `ได้คืน ${formatMoney(effect)}`;
  if (effect < 0) return `ต้องคืน ${formatMoney(-effect)}`;
  return "พอดี";
}

/** Only while it has no contributions and no Fund Expenses can the Holder change or the Group Fund be deleted. */
export function isUnused(groupFund: Pick<GroupFund, "contributions" | "spent">): boolean {
  return groupFund.contributions.length === 0 && groupFund.spent === 0;
}

/** Error codes meaning the page the User acted on is out of date: it is re-rendered under the backend's message. */
const STALE_CODES = new Set([
  "group_fund_closed",
  "group_fund_open",
  "group_fund_not_found",
  "group_fund_exists",
  "group_fund_in_use",
  "contribution_not_found",
  "settled_after_close",
]);

export function isStaleGroupFundError(code: string): boolean {
  return STALE_CODES.has(code);
}

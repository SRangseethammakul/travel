import type { Member } from "@/lib/api/types";
import { isRemoved } from "@/lib/members";

interface LockableExpense {
  payerId: string;
  amount: number;
  shares: readonly { memberId: string; amount: number }[];
}

/**
 * A removed Member's figure on an Expense: what they paid minus their share (satang). The backend refuses
 * (409 member_removed) any change to an old Expense that moves this number, so it is only used to warn.
 */
export function memberFigure(expense: LockableExpense, memberId: string): number {
  const share = expense.shares.find((s) => s.memberId === memberId)?.amount ?? 0;
  return (expense.payerId === memberId ? expense.amount : 0) - share;
}

/** Real names (no " (ออกแล้ว)") of removed Members whose figure on this Expense is not 0, so its money cannot change. */
export function lockedMemberNames(
  expense: LockableExpense,
  members: readonly Pick<Member, "id" | "displayName" | "status">[],
): string[] {
  return members.filter((m) => isRemoved(m) && memberFigure(expense, m.id) !== 0).map((m) => m.displayName);
}

/** "A", "A และ B", "A, B และ C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} และ${names[names.length - 1]}`;
}

/** Calm notice for the edit form. Empty list = no notice. */
export function lockedEditNotice(names: readonly string[]): string | null {
  if (!names.length) return null;
  const who = joinNames(names);
  const figure = names.length > 1 ? "เปลี่ยนยอดของทุกคนที่ออก" : `เปลี่ยนยอดของ ${who}`;
  return `${who} ออกจากทริปแล้ว ${figure} ไม่ได้ แก้ชื่อ โน้ต และรูปได้ตามปกติ`;
}

/** Extra line in the delete confirmation. */
export function lockedDeleteNote(names: readonly string[]): string | null {
  if (!names.length) return null;
  return `${joinNames(names)} ออกจากทริปแล้ว รายการนี้มียอดของเขาอยู่ ระบบอาจไม่ให้ลบ`;
}

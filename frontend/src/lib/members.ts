import type { Member } from "@/lib/api/types";

/** Suffix shown after the name of a Member who has left the Trip but is still named in its records. */
export const REMOVED_SUFFIX = " (ออกแล้ว)";
/** Used only when an id is in no Member list at all (should not happen once removed Members are loaded). */
export const UNKNOWN_MEMBER_NAME = "สมาชิกที่ออกไปแล้ว";

export function isRemoved(m: Pick<Member, "status">): boolean {
  return m.status === "removed";
}

/** A Member who can still be picked or counted: not removed. `pending` ones are handled by each caller. */
export function currentMembers<T extends Pick<Member, "status">>(list: readonly T[]): T[] {
  return list.filter((m) => !isRemoved(m));
}

/** The real name, followed by ` (ออกแล้ว)` for a removed Member. */
export function memberLabel(m: Pick<Member, "displayName" | "status">): string {
  return isRemoved(m) ? `${m.displayName}${REMOVED_SUFFIX}` : m.displayName;
}

/** Name for an id from a list that includes removed Members; never undefined and never throws. */
export function nameOf(byId: ReadonlyMap<string, Pick<Member, "displayName" | "status">>, id: string): string {
  const m = byId.get(id);
  return m ? memberLabel(m) : UNKNOWN_MEMBER_NAME;
}

/** Stand-in for an id that no list knows, so a page can render a row instead of crashing. */
export function placeholderMember(id: string, tripId = ""): Member {
  return { id, tripId, userId: null, displayName: UNKNOWN_MEMBER_NAME, role: "viewer", color: "slate" };
}

/** Member for an id, or a placeholder when the id is unknown. */
export function memberOrPlaceholder(byId: ReadonlyMap<string, Member>, id: string): Member {
  return byId.get(id) ?? placeholderMember(id);
}

/** A copy whose `displayName` already carries ` (ออกแล้ว)` for a removed Member, for pages that print `displayName` in many places. */
export function labelled(m: Member): Member {
  return isRemoved(m) ? { ...m, displayName: memberLabel(m) } : m;
}

/**
 * Members for the Expense form when editing: every current Member, plus removed Members the Expense already names
 * (as payer or sharer) so saving does not silently drop them. Removed ones carry `removed` and ` (ออกแล้ว)`.
 */
export function expenseFormMembers(
  all: readonly Member[],
  expense: { payerId: string; fromGroupFund?: boolean | undefined; shares: readonly { memberId: string }[] },
): { id: string; name: string; color: Member["color"]; avatarUrl?: string; removed?: boolean }[] {
  const named = new Set(expense.shares.map((s) => s.memberId));
  if (!expense.fromGroupFund) named.add(expense.payerId);
  return all
    .filter((m) => !isRemoved(m) || named.has(m.id))
    .map((m) => ({
      id: m.id,
      name: memberLabel(m),
      color: m.color,
      ...(m.avatarUrl ? { avatarUrl: m.avatarUrl } : {}),
      ...(isRemoved(m) ? { removed: true } : {}),
    }));
}

import type { Expense, GroupFund, Member } from "@/lib/api/types";
import { memberLabel } from "@/lib/members";
import type { ExpenseFormInitial, FormGroupFund } from "./ExpenseForm";

/** What the form needs of the Group Fund: the Holder's name (they may have left the trip: "คนถือกอง") and the balance. */
export function formGroupFund(groupFund: GroupFund | null, members: Pick<Member, "id" | "displayName" | "status">[]): FormGroupFund | null {
  if (!groupFund) return null;
  return {
    holderId: groupFund.holderId,
    holderName: (() => {
      const h = members.find((m) => m.id === groupFund.holderId);
      return h ? memberLabel(h) : "คนถือกอง";
    })(),
    status: groupFund.status,
    balance: groupFund.balance,
  };
}

/** Starting values of the AddExpense form: blank for a new expense, or restored from an existing one. */
export function expenseFormInitial(
  expense: Expense | null,
  opts: { me: Member; members: Member[]; defaultDate: string; slipName?: string | null },
): ExpenseFormInitial {
  if (!expense) {
    return {
      title: "",
      category: "food",
      payerId: opts.me.id,
      fromGroupFund: false,
      method: "promptpay",
      cardName: "",
      date: opts.defaultDate,
      amount: 0,
      splitMode: "equal",
      participantIds: opts.members.map((m) => m.id),
      amounts: {},
      weights: {},
      note: "",
      slipName: null,
    };
  }
  return {
    title: expense.title,
    category: expense.category,
    // A Fund Expense has no payer (its payerId is the Holder): start from me, so switching back to a Member has a sensible default.
    payerId: expense.fromGroupFund ? opts.me.id : expense.payerId,
    fromGroupFund: expense.fromGroupFund === true,
    method: expense.method,
    cardName: expense.cardName ?? "",
    date: expense.date,
    amount: expense.amount,
    splitMode: expense.splitMode,
    participantIds: expense.shares.map((s) => s.memberId),
    amounts: expense.splitMode === "amount" ? Object.fromEntries(expense.shares.map((s) => [s.memberId, s.amount])) : {},
    weights: Object.fromEntries(expense.shares.filter((s) => s.weight).map((s) => [s.memberId, s.weight!])),
    note: expense.note ?? "",
    slipName: opts.slipName ?? null,
  };
}

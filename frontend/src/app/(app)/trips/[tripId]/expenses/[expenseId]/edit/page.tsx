import { notFound, redirect } from "next/navigation";
import { ExpenseForm } from "@/components/expenses/ExpenseForm";
import { expenseFormInitial, formGroupFund } from "@/components/expenses/form-initial";
import { BackHeader } from "@/components/ui/BackHeader";
import { getDocument, getExpense, getExpenses, getGroupFund, getMembersIncludingRemoved, getPersonalExpenses, requireTripMember } from "@/lib/api";
import { lockedMemberNames } from "@/lib/expense-lock";
import { usedCardNames } from "@/lib/card-name";
import { expenseFormMembers } from "@/lib/members";
import { canEditExpense } from "@/lib/permissions";

export default async function EditExpensePage({ params }: PageProps<"/trips/[tripId]/expenses/[expenseId]/edit">) {
  const { tripId, expenseId } = await params;
  const { trip, me } = await requireTripMember(tripId);
  const expense = await getExpense(tripId, expenseId);
  if (!expense) notFound();
  const detail = `/trips/${encodeURIComponent(tripId)}/expenses/${encodeURIComponent(expenseId)}`;
  if (!canEditExpense(me, expense)) redirect(detail);
  const [everyMember, slip, expenses, personal, groupFund] = await Promise.all([
    getMembersIncludingRemoved(tripId),
    expense.slipDocId ? getDocument(tripId, expense.slipDocId) : Promise.resolve(null),
    getExpenses(tripId),
    getPersonalExpenses(tripId),
    getGroupFund(tripId),
  ]);

  // Current Members, plus removed ones this Expense already names (kept, never offered as a choice).
  const formMembers = expenseFormMembers(everyMember, expense);
  const members = everyMember.filter((m) => formMembers.some((f) => f.id === m.id));

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-surface">
      <BackHeader title="แก้ไขค่าใช้จ่าย" href={detail} kind="close" />
      <ExpenseForm
        tripId={tripId}
        expenseId={expense.id}
        trip={{ startDate: trip.startDate, endDate: trip.endDate }}
        members={formMembers}
        initial={expenseFormInitial(expense, { me, members, defaultDate: expense.date, slipName: slip?.name ?? null })}
        groupFund={formGroupFund(groupFund, everyMember)}
        usedCardNames={usedCardNames(expenses, personal)}
        lockedNames={lockedMemberNames(expense, everyMember)}
      />
    </div>
  );
}

import { collections } from "../db/collections.js";
import { MAX_EXPENSE_PHOTOS, type ExpenseDoc, type ExpensePhotoDoc } from "../schemas/models.js";

/** A11 — by date, then createdAt (`expenses_trip_date`, fully index-ordered). */
export function findExpenses(tripId: string): Promise<ExpenseDoc[]> {
  return collections
    .expenses()
    .find({ tripId })
    .sort({ date: 1, createdAt: 1 })
    .toArray();
}

export function findExpense(tripId: string, expenseId: string): Promise<ExpenseDoc | null> {
  return collections.expenses().findOne({ _id: expenseId, tripId });
}

export async function insertExpense(doc: ExpenseDoc): Promise<void> {
  await collections.expenses().insertOne(doc);
}

/**
 * Changes the given fields in one operation, so the Shares and the amount always change together, and
 * removes the optional fields in `unset`. Never touches `photos`, which upload / delete change concurrently.
 */
export function updateExpense(
  tripId: string,
  expenseId: string,
  set: Partial<ExpenseDoc>,
  unset: (keyof ExpenseDoc)[],
): Promise<ExpenseDoc | null> {
  return collections.expenses().findOneAndUpdate(
    { _id: expenseId, tripId },
    { $set: set, ...(unset.length > 0 ? { $unset: Object.fromEntries(unset.map((k) => [k, ""])) } : {}) },
    { returnDocument: "after" },
  );
}

/** The deleted document (null = already gone), so the caller removes the photos it really had. */
export function deleteExpense(tripId: string, expenseId: string): Promise<ExpenseDoc | null> {
  return collections.expenses().findOneAndDelete({ _id: expenseId, tripId });
}

/** Appends a photo unless the Expense already has the maximum. False = Expense gone or full. */
export async function pushExpensePhoto(tripId: string, expenseId: string, photo: ExpensePhotoDoc): Promise<boolean> {
  const r = await collections
    .expenses()
    .updateOne({ _id: expenseId, tripId, [`photos.${MAX_EXPENSE_PHOTOS - 1}`]: { $exists: false } }, { $push: { photos: photo } });
  return r.modifiedCount === 1;
}

/** Removes a photo from an Expense. False = nothing removed (Expense or photo already gone). */
export async function pullExpensePhoto(tripId: string, expenseId: string, photoId: string): Promise<boolean> {
  const r = await collections.expenses().updateOne({ _id: expenseId, tripId }, { $pull: { photos: { _id: photoId } } });
  return r.modifiedCount === 1;
}

/** Expense by id alone, for the signed-URL route (no session there). */
export function findExpenseById(expenseId: string): Promise<ExpenseDoc | null> {
  return collections.expenses().findOne({ _id: expenseId });
}

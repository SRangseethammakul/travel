import type { UpdateFilter } from "mongodb";
import { collections } from "../db/collections.js";
import { MAX_EXPENSE_PHOTOS, type ExpensePhotoDoc, type PersonalExpenseDoc } from "../schemas/models.js";

/**
 * Personal Expenses are private: every query filters on `ownerId` in the query itself
 * (never after fetching). Uses `personalExpenses_trip_owner_date`.
 */
export function listPersonalExpenses(tripId: string, ownerId: string): Promise<PersonalExpenseDoc[]> {
  return collections.personalExpenses().find({ tripId, ownerId }).sort({ date: 1, createdAt: 1 }).toArray();
}

export function findPersonalExpense(tripId: string, ownerId: string, id: string): Promise<PersonalExpenseDoc | null> {
  return collections.personalExpenses().findOne({ _id: id, tripId, ownerId });
}

export async function insertPersonalExpense(doc: PersonalExpenseDoc): Promise<void> {
  await collections.personalExpenses().insertOne(doc);
}

/** null when the record does not exist or belongs to someone else. */
export function updatePersonalExpense(
  tripId: string,
  ownerId: string,
  id: string,
  update: UpdateFilter<PersonalExpenseDoc>,
): Promise<PersonalExpenseDoc | null> {
  return collections.personalExpenses().findOneAndUpdate({ _id: id, tripId, ownerId }, update, { returnDocument: "after" });
}

/** The deleted record, or null when it does not exist or belongs to someone else. */
export function deletePersonalExpense(tripId: string, ownerId: string, id: string): Promise<PersonalExpenseDoc | null> {
  return collections.personalExpenses().findOneAndDelete({ _id: id, tripId, ownerId });
}

/** When a Member is hard-deleted: drop their Personal Expenses. Returns their photo file keys for the caller to remove. */
export async function removeMemberPersonalExpenses(tripId: string, memberId: string): Promise<string[]> {
  const docs = await collections.personalExpenses().find({ tripId, ownerId: memberId, "photos.0": { $exists: true } }, { projection: { photos: 1 } }).toArray();
  await collections.personalExpenses().deleteMany({ tripId, ownerId: memberId });
  return docs.flatMap((d) => (d.photos ?? []).map((p) => p.fileKey));
}

/** Appends a photo unless the record already has the maximum. False = record gone, not yours, or full. */
export async function pushPersonalExpensePhoto(tripId: string, ownerId: string, id: string, photo: ExpensePhotoDoc): Promise<boolean> {
  const r = await collections
    .personalExpenses()
    .updateOne({ _id: id, tripId, ownerId, [`photos.${MAX_EXPENSE_PHOTOS - 1}`]: { $exists: false } }, { $push: { photos: photo } });
  return r.modifiedCount === 1;
}

/** False = nothing removed (record gone, not yours, or photo already gone). */
export async function pullPersonalExpensePhoto(tripId: string, ownerId: string, id: string, photoId: string): Promise<boolean> {
  const r = await collections.personalExpenses().updateOne({ _id: id, tripId, ownerId }, { $pull: { photos: { _id: photoId } } });
  return r.modifiedCount === 1;
}

/** By id alone, for the signed-URL route (no session there). */
export function findPersonalExpenseById(id: string): Promise<PersonalExpenseDoc | null> {
  return collections.personalExpenses().findOne({ _id: id });
}

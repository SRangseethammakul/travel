"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "./expense-actions";
import { flash } from "./flash";
import { actionError, apiFetch, tripPath } from "./http";
import type { PlacePhotoUploadResult } from "./place-photo-actions";
import type { ExpensePhoto, ID } from "./types";

/**
 * Expense Photos (B31a/B31b on a group Expense, B47a/B47b on a Personal Expense).
 * Same shape as the Place photo actions: one photo per call, the backend decides who may.
 */

const expensePhotos = (tripId: ID, expenseId: ID) => `${tripPath(tripId)}/expenses/${encodeURIComponent(expenseId)}/photos`;
const personalPhotos = (tripId: ID, id: ID) => `${tripPath(tripId)}/personal-expenses/${encodeURIComponent(id)}/photos`;

async function upload(tripId: ID, path: string, form: FormData): Promise<PlacePhotoUploadResult> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "ไม่พบไฟล์ที่เลือก ลองเลือกรูปใหม่", code: "file_required" };
  const body = new FormData();
  body.append("file", file, file.name);
  try {
    await apiFetch<ExpensePhoto>(path, { method: "POST", form: body });
  } catch (e) {
    return actionError(e);
  }
  revalidatePath(`/trips/${encodeURIComponent(tripId)}`, "layout");
  return null;
}

async function remove(tripId: ID, path: string, photoId: ID): Promise<ActionResult> {
  try {
    await apiFetch<void>(`${path}/${encodeURIComponent(photoId)}`, { method: "DELETE" });
  } catch (e) {
    return { error: actionError(e).error };
  }
  revalidatePath(`/trips/${encodeURIComponent(tripId)}`, "layout");
  return null;
}

/** B31a */
export async function uploadExpensePhotoAction(tripId: ID, expenseId: ID, form: FormData): Promise<PlacePhotoUploadResult> {
  return upload(tripId, expensePhotos(tripId, expenseId), form);
}

/** B31b */
export async function deleteExpensePhotoAction(tripId: ID, expenseId: ID, photoId: ID): Promise<ActionResult> {
  return remove(tripId, expensePhotos(tripId, expenseId), photoId);
}

/** B47a */
export async function uploadPersonalExpensePhotoAction(tripId: ID, id: ID, form: FormData): Promise<PlacePhotoUploadResult> {
  return upload(tripId, personalPhotos(tripId, id), form);
}

/** B47b */
export async function deletePersonalExpensePhotoAction(tripId: ID, id: ID, photoId: ID): Promise<ActionResult> {
  return remove(tripId, personalPhotos(tripId, id), photoId);
}

/** Leaves the toast for the page the form opens next, when some picked photos did not upload. */
export async function flashPhotoFailures(failed: number): Promise<void> {
  await flash(`บันทึกแล้ว แต่อัปโหลดรูปไม่สำเร็จ ${failed} รูป เพิ่มรูปอีกครั้งในหน้ารายละเอียด`, { tone: "error" });
}

import { assertOwnerOrCreator } from "../auth/ownership.js";
import { newId } from "../db/ids.js";
import { sniffImageMime } from "../domain/file-type.js";
import { HttpError } from "../errors.js";
import { findExpense, findExpenseById, pullExpensePhoto, pushExpensePhoto } from "../models/expense.model.js";
import {
  findPersonalExpense,
  findPersonalExpenseById,
  pullPersonalExpensePhoto,
  pushPersonalExpensePhoto,
} from "../models/personal-expense.model.js";
import { MAX_EXPENSE_PHOTOS, type ExpensePhotoDoc, type MemberDoc } from "../schemas/models.js";
import { PHOTO_URL_TTL_MS, readStoredFile, removeFiles, saveFile, signedFileUrl, verifyFileSignature } from "../storage/files.js";

/*
 * Photos of a group Expense or a Personal Expense (not the Slip). No Activity entries.
 * The two kinds share all the file handling; they differ in who may touch them and where they live.
 */

export type PhotoKind = "expense" | "personal-expense";

const ROUTE: Record<PhotoKind, string> = { expense: "expenses", "personal-expense": "personal-expenses" };

const expenseNotFound = () => new HttpError(404, "expense_not_found", "ไม่พบรายการนี้ อาจถูกลบไปแล้ว");
const personalNotFound = () => new HttpError(404, "personal_expense_not_found", "ไม่พบรายการนี้ อาจถูกลบไปแล้ว");
const photoNotFound = () => new HttpError(404, "photo_not_found", "ไม่พบรูปนี้");
const full = () => new HttpError(409, "photo_limit", `แต่ละรายการใส่รูปได้ไม่เกิน ${MAX_EXPENSE_PHOTOS} รูป`);
const notYours = "คุณเพิ่มหรือลบรูปได้เฉพาะรายการที่ตัวเองเพิ่ม";

/** What the signature of a local photo URL covers. It includes the kind, so one kind's signature never opens the other's path. */
const subjectOf = (kind: PhotoKind, id: string, photoId: string) => `${kind}-photo:${id}:${photoId}`;

/** A photo with its short-lived URL; the controller turns it into the API JSON. */
export interface SignedPhoto {
  photo: ExpensePhotoDoc;
  signed: { url: string; expiresAt: Date };
}

async function signPhoto(kind: PhotoKind, id: string, photo: ExpensePhotoDoc): Promise<SignedPhoto> {
  const signed = await signedFileUrl(
    {
      fileKey: photo.fileKey,
      mime: photo.mime,
      local: {
        path: `/api/files/${ROUTE[kind]}/${encodeURIComponent(id)}/photos/${encodeURIComponent(photo._id)}`,
        subject: subjectOf(kind, id, photo._id),
      },
    },
    PHOTO_URL_TTL_MS,
  );
  return { photo, signed };
}

/** The signed photos of each record, keyed by its id (records without photos are left out). */
export async function signedPhotosOf(kind: PhotoKind, docs: { _id: string; photos?: ExpensePhotoDoc[] }[]): Promise<Map<string, SignedPhoto[]>> {
  const entries = await Promise.all(
    docs.filter((d) => d.photos?.length).map(async (d) => [d._id, await Promise.all(d.photos!.map((ph) => signPhoto(kind, d._id, ph)))] as const),
  );
  return new Map(entries);
}

/** The shared upload path once the caller has checked the record exists and may be changed. */
async function addPhoto(
  kind: PhotoKind,
  me: MemberDoc,
  doc: { _id: string; photos?: ExpensePhotoDoc[] },
  file: { buffer: Buffer; size: number } | null,
  push: (photo: ExpensePhotoDoc) => Promise<boolean>,
  stillThere: () => Promise<boolean>,
  notFound: () => HttpError,
): Promise<SignedPhoto> {
  if (!file) throw new HttpError(400, "file_required", "กรุณาเลือกไฟล์");
  const mime = sniffImageMime(file.buffer);
  if (!mime) throw new HttpError(400, "unsupported_file_type", "รองรับเฉพาะรูปภาพ (JPEG, PNG, HEIC, WebP)");
  if ((doc.photos?.length ?? 0) >= MAX_EXPENSE_PHOTOS) throw full();

  const _id = newId();
  const photo: ExpensePhotoDoc = {
    _id,
    fileKey: `${me.tripId}/${ROUTE[kind]}/${doc._id}/${_id}`,
    mime,
    size: file.size,
    uploadedBy: me._id,
    createdAt: new Date(),
  };
  await saveFile(photo.fileKey, file.buffer, mime);
  if (!(await push(photo))) {
    await removeFiles([photo.fileKey]); // lost a race: the record filled up (or was deleted) meanwhile
    throw (await stillThere()) ? full() : notFound();
  }
  return signPhoto(kind, doc._id, photo);
}

/** Group Expense: the owner, or the editor who created it. The type comes from the bytes. */
export async function uploadToExpense(me: MemberDoc, expenseId: string, file: { buffer: Buffer; size: number } | null): Promise<SignedPhoto> {
  const expense = await findExpense(me.tripId, expenseId);
  if (!expense) throw expenseNotFound();
  assertOwnerOrCreator(me, expense.createdBy, notYours);
  return addPhoto(
    "expense",
    me,
    expense,
    file,
    (photo) => pushExpensePhoto(me.tripId, expenseId, photo),
    async () => (await findExpense(me.tripId, expenseId)) !== null,
    expenseNotFound,
  );
}

/** Group Expense: the owner, or the editor who created it. */
export async function removeFromExpense(me: MemberDoc, expenseId: string, photoId: string): Promise<void> {
  const expense = await findExpense(me.tripId, expenseId);
  if (!expense) throw expenseNotFound();
  assertOwnerOrCreator(me, expense.createdBy, notYours);
  const photo = expense.photos?.find((p) => p._id === photoId);
  if (!photo) throw photoNotFound();
  if (await pullExpensePhoto(me.tripId, expenseId, photoId)) await removeFiles([photo.fileKey]);
}

/** Personal Expense: only its owner (anyone else gets the same 404 as the Personal Expense endpoints). */
export async function uploadToPersonal(me: MemberDoc, id: string, file: { buffer: Buffer; size: number } | null): Promise<SignedPhoto> {
  const record = await findPersonalExpense(me.tripId, me._id, id);
  if (!record) throw personalNotFound();
  return addPhoto(
    "personal-expense",
    me,
    record,
    file,
    (photo) => pushPersonalExpensePhoto(me.tripId, me._id, id, photo),
    async () => (await findPersonalExpense(me.tripId, me._id, id)) !== null,
    personalNotFound,
  );
}

/** Personal Expense: only its owner. */
export async function removeFromPersonal(me: MemberDoc, id: string, photoId: string): Promise<void> {
  const record = await findPersonalExpense(me.tripId, me._id, id);
  if (!record) throw personalNotFound();
  const photo = record.photos?.find((p) => p._id === photoId);
  if (!photo) throw photoNotFound();
  if (await pullPersonalExpensePhoto(me.tripId, me._id, id, photoId)) await removeFiles([photo.fileKey]);
}

/** Local driver only; public, but only with a valid unexpired signature made for this kind (`query` null = malformed). */
export async function serve(
  kind: PhotoKind,
  id: string,
  photoId: string,
  query: { exp: number; sig: string } | null,
): Promise<{ photo: ExpensePhotoDoc; bytes: Buffer }> {
  if (!query || !verifyFileSignature(subjectOf(kind, id, photoId), query.exp, query.sig)) {
    throw new HttpError(403, "invalid_signature", "ลิงก์หมดอายุหรือไม่ถูกต้อง");
  }
  const doc = kind === "expense" ? await findExpenseById(id) : await findPersonalExpenseById(id);
  const photo = doc?.photos?.find((p) => p._id === photoId);
  const bytes = photo ? await readStoredFile(photo.fileKey) : null;
  if (!photo || !bytes) throw photoNotFound();
  return { photo, bytes };
}

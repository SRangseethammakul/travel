import type { RequestHandler } from "express";
import { currentMember } from "../auth/middleware.js";
import { SignedFileQuery } from "../schemas/document.inputs.js";
import type { ExpensePhotoDoc } from "../schemas/models.js";
import * as photos from "../services/expense-photo.service.js";
import { expensePhotoView, type ExpensePhotoView } from "../views/expense.view.js";
import { param } from "./params.js";

/** The signed photos of each record as API JSON, keyed by record id (for the Expense / Personal Expense views). */
export async function photoViewsOf(
  kind: photos.PhotoKind,
  docs: { _id: string; photos?: ExpensePhotoDoc[] }[],
): Promise<Map<string, ExpensePhotoView[]>> {
  const signed = await photos.signedPhotosOf(kind, docs);
  return new Map([...signed].map(([id, list]) => [id, list.map((p) => expensePhotoView(p.photo, p.signed))] as const));
}

/** B31a POST /api/trips/:tripId/expenses/:expenseId/photos (multipart `file`) — owner, or the editor who created the Expense. */
export const uploadExpensePhoto: RequestHandler = async (req, res) => {
  const { photo, signed } = await photos.uploadToExpense(currentMember(req), param(req, "expenseId"), req.file ?? null);
  res.status(201).json(expensePhotoView(photo, signed));
};

/** B31b DELETE /api/trips/:tripId/expenses/:expenseId/photos/:photoId — owner, or the editor who created the Expense. */
export const removeExpensePhoto: RequestHandler = async (req, res) => {
  await photos.removeFromExpense(currentMember(req), param(req, "expenseId"), param(req, "photoId"));
  res.status(204).end();
};

/** B47a POST /api/trips/:tripId/personal-expenses/:id/photos (multipart `file`) — owner of the record only. */
export const uploadPersonalExpensePhoto: RequestHandler = async (req, res) => {
  const { photo, signed } = await photos.uploadToPersonal(currentMember(req), param(req, "id"), req.file ?? null);
  res.status(201).json(expensePhotoView(photo, signed));
};

/** B47b DELETE /api/trips/:tripId/personal-expenses/:id/photos/:photoId — owner of the record only. */
export const removePersonalExpensePhoto: RequestHandler = async (req, res) => {
  await photos.removeFromPersonal(currentMember(req), param(req, "id"), param(req, "photoId"));
  res.status(204).end();
};

const serveFor =
  (kind: photos.PhotoKind): RequestHandler =>
  async (req, res) => {
    const query = SignedFileQuery.safeParse(req.query);
    const { photo, bytes } = await photos.serve(kind, param(req, "id"), param(req, "photoId"), query.success ? query.data : null);
    res.set({ "Content-Type": photo.mime, "Cache-Control": "private, no-store" });
    res.send(bytes);
  };

/** GET /api/files/expenses/:id/photos/:photoId?exp&sig — local driver only; public, but only with a valid unexpired signature. */
export const serveExpensePhoto = serveFor("expense");

/** GET /api/files/personal-expenses/:id/photos/:photoId?exp&sig — same, signature made for a Personal Expense only. */
export const servePersonalExpensePhoto = serveFor("personal-expense");

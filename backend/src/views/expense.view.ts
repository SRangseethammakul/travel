import type { ExpenseDoc } from "../schemas/models.js";
import { placePhotoView } from "./place.view.js";
import { serialize } from "./serialize.js";

/** A photo as the API returns it: no `fileKey`, plus a freshly signed URL (same shape as a Place photo). */
export const expensePhotoView = placePhotoView;
export type ExpensePhotoView = ReturnType<typeof expensePhotoView>;

/** `photos` (already signed by the controller) replaces the stored ones, which carry `fileKey`s. */
export const expenseView = (doc: ExpenseDoc, photos: ExpensePhotoView[] = []) => ({ ...serialize({ ...doc, photos: undefined }), photos });

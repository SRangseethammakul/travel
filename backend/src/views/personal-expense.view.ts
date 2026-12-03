import type { PersonalExpenseDoc } from "../schemas/models.js";
import type { ExpensePhotoView } from "./expense.view.js";
import { serialize } from "./serialize.js";

/** `photos` (already signed by the controller) replaces the stored ones, which carry `fileKeys`. */
export const personalExpenseView = (doc: PersonalExpenseDoc, photos: ExpensePhotoView[] = []) => ({
  ...serialize({ ...doc, photos: undefined }),
  photos,
});

"use client";

import { PhotoGallery } from "@/components/photos/PhotoGallery";
import {
  deleteExpensePhotoAction,
  deletePersonalExpensePhotoAction,
  uploadExpensePhotoAction,
  uploadPersonalExpensePhotoAction,
} from "@/lib/api/expense-photo-actions";
import type { ExpensePhoto, ID } from "@/lib/api/types";

interface ExpensePhotosProps {
  tripId: ID;
  /** Expense id, or Personal Expense id when `personal`. */
  id: ID;
  title: string;
  photos: ExpensePhoto[];
  /** Owner / the creator of the group Expense, or the owner of the Personal Expense. UI only; the backend decides. */
  canManage: boolean;
  personal?: boolean;
  className?: string;
}

/** Expense Photos on a detail page: grid, full-size viewer, add and delete at once when allowed. */
export function ExpensePhotos({ tripId, id, title, photos, canManage, personal = false, className }: ExpensePhotosProps) {
  return (
    <PhotoGallery
      subject={title}
      noun="รายการนี้"
      photos={photos}
      canAdd={canManage}
      canDelete={() => canManage}
      upload={(form) => (personal ? uploadPersonalExpensePhotoAction(tripId, id, form) : uploadExpensePhotoAction(tripId, id, form))}
      remove={(photoId) => (personal ? deletePersonalExpensePhotoAction(tripId, id, photoId) : deleteExpensePhotoAction(tripId, id, photoId))}
      emptyHint="ยังไม่มีรูป เพิ่มรูปของที่ซื้อหรือบรรยากาศไว้เป็นความจำ"
      {...(className ? { className } : {})}
    />
  );
}

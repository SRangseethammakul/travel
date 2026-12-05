"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { removeExpense } from "@/lib/api/expense-actions";
import { lockedDeleteNote } from "@/lib/expense-lock";
import type { ID } from "@/lib/api/types";

/** "ลบรายการนี้" + confirmation sheet (ExpenseDetail mockup). */
export function DeleteExpenseButton({ tripId, expenseId, title, lockedNames = [] }: { tripId: ID; expenseId: ID; title: string; lockedNames?: string[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const result = await removeExpense(tripId, expenseId);
      if (result?.error) {
        // The dialog stays open with the reason, so the Member sees why and can cancel.
        setError(result.error);
      }
    });

  const close = () => {
    setOpen(false);
    setError("");
  };
  const note = lockedDeleteNote(lockedNames);

  return (
    <>
      <Button variant="danger-outline" block icon={<Icon name="trash" size={18} />} onClick={() => {
          setError("");
          setOpen(true);
        }}>
        ลบรายการนี้
      </Button>
      <ConfirmDialog
        open={open}
        title={`ลบ "${title}"?`}
        description="ยอดที่ทุกคนต้องจ่ายจะคำนวณใหม่ และสมาชิกทุกคนจะได้รับแจ้งเตือน"
        confirmLabel="ลบรายการ"
        pending={pending}
        onConfirm={confirm}
        onCancel={close}
      >
        {note ? <p className="m-0 text-[13px] leading-normal text-ink-muted">{note}</p> : null}
        {error ? (
          <p role="alert" className="m-0 rounded-chip bg-danger-soft px-3 py-2 text-[13px] leading-normal font-semibold text-danger-ink">
            {error}
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

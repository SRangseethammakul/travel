"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Money } from "@/components/ui/Money";
import { closeGroupFund, reopenGroupFund } from "@/lib/api/group-fund-actions";
import type { ID } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import type { ClosingLine } from "@/lib/group-fund";
import { ErrorText } from "./ErrorText";
import { useFundAction } from "./use-fund-action";

/** "ปิดกอง": the dialog previews each person's result, then goes to Summary where the transfers are. */
export function CloseFundButton({ tripId, lines, summaryHref }: { tripId: ID; lines: ClosingLine[]; summaryHref: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { error, setError, dismiss, pending, run } = useFundAction();

  const confirm = () => run(() => closeGroupFund(tripId), () => router.push(summaryHref));

  return (
    <>
      <Button
        variant="secondary"
        size="lg"
        block
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        ปิดกอง
      </Button>
      <ConfirmDialog
        open={open}
        tone="primary"
        title="ปิดกองกลาง?"
        description="เงินที่เหลือหรือขาดจะรวมเข้าใน “ใครต้องโอนให้ใคร” หลังปิดแล้วจะลงเงินหรือจ่ายจากกองเพิ่มไม่ได้"
        confirmLabel="ปิดกอง"
        pending={pending}
        onConfirm={confirm}
        onCancel={() => {
          dismiss();
          setOpen(false);
        }}
      >
        {lines.length ? (
          <ul aria-label="ผลของแต่ละคนเมื่อปิดกอง" className="m-0 flex list-none flex-col gap-1.5 rounded-tile bg-bg p-3 text-sm">
            {lines.map((l) => (
              <li key={l.memberId} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">{l.name}</span>
                <span className={cn("shrink-0 font-semibold", l.effect > 0 ? "text-primary" : "text-danger")}>
                  {l.effect > 0 ? "ได้คืน " : "ต้องคืน "}
                  <Money value={Math.abs(l.effect)} className="font-sans" />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 rounded-tile bg-bg p-3 text-sm text-ink-subtle">ไม่มีใครได้คืนหรือต้องคืน ทุกคนลงเงินพอดีกับที่ใช้</p>
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </ConfirmDialog>
    </>
  );
}

/** "เปิดกองอีกครั้ง": only offered while `canReopen`; the backend still refuses if a transfer was reported meanwhile. */
export function ReopenFundButton({ tripId }: { tripId: ID }) {
  const [open, setOpen] = useState(false);
  const { error, setError, dismiss, pending, run } = useFundAction();

  const confirm = () => run(() => reopenGroupFund(tripId), () => setOpen(false));

  return (
    <>
      <Button
        variant="secondary"
        size="lg"
        block
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        เปิดกองอีกครั้ง
      </Button>
      <ConfirmDialog
        open={open}
        tone="primary"
        title="เปิดกองกลางอีกครั้ง?"
        description="ยอดที่เหลือหรือขาดจะออกจาก “ใครต้องโอนให้ใคร” และกลับมาลงเงินหรือจ่ายจากกองได้ เปิดได้เฉพาะตอนที่ยังไม่มีใครแจ้งโอนหลังปิดกอง"
        confirmLabel="เปิดกอง"
        pending={pending}
        onConfirm={confirm}
        onCancel={() => {
          dismiss();
          setOpen(false);
        }}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
      </ConfirmDialog>
    </>
  );
}

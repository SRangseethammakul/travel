"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { deleteGroupFund, updateGroupFund } from "@/lib/api/group-fund-actions";
import type { ID } from "@/lib/api/types";
import { formatMoney } from "@/lib/money/format";
import { parseBahtInput, satangToInput } from "@/lib/money/input";
import { ErrorText } from "./ErrorText";
import { MemberPicker, type PickerMember } from "./MemberPicker";
import { MoneyField } from "./MoneyField";
import { useFundAction } from "./use-fund-action";

type Sheet = "target" | "holder" | "delete" | null;

/**
 * Manager only. The target can change while the Group Fund is open; the Holder can change and the Group Fund
 * can be deleted only while it is unused (no contributions, no Fund Expenses): the backend enforces both.
 */
export function FundSettings({
  tripId,
  members,
  holderId,
  holderName,
  target,
  open,
  unused,
}: {
  tripId: ID;
  members: PickerMember[];
  holderId: ID;
  holderName: string;
  target?: number;
  open: boolean;
  unused: boolean;
}) {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [targetText, setTargetText] = useState("");
  const [newHolder, setNewHolder] = useState<ID | null>(holderId);
  const { error, setError, dismiss, pending, run: runAction } = useFundAction();

  const show = (s: Exclude<Sheet, null>) => {
    setError("");
    setTargetText(target ? satangToInput(target) : "");
    setNewHolder(holderId);
    setSheet(s);
  };

  const run = (fn: () => ReturnType<typeof updateGroupFund>) => runAction(fn, () => setSheet(null));

  const saveTarget = () => {
    const satang = parseBahtInput(targetText);
    if (satang === null) return setError("ใส่ยอดเก็บคนละเป็นตัวเลข");
    setError("");
    run(() => updateGroupFund(tripId, { targetPerMember: satang > 0 ? satang : null }));
  };

  const saveHolder = () => {
    if (!newHolder || newHolder === holderId) return setSheet(null);
    setError("");
    run(() => updateGroupFund(tripId, { holderId: newHolder }));
  };

  if (!open && !unused) return null;

  const rowButton = "min-h-11 shrink-0 cursor-pointer rounded-chip border border-line-strong bg-surface px-3 text-sm font-semibold text-ink hover:bg-bg";

  return (
    <Card as="section" className="gap-1" aria-labelledby="fund-settings">
      <h2 id="fund-settings" className="m-0 mb-1 font-display text-[17px] font-semibold">
        ตั้งค่ากองกลาง
      </h2>
      {open ? (
        <div className="flex items-center justify-between gap-3 border-t border-line-soft py-2">
          <span className="flex min-w-0 flex-col">
            <span className="text-[13px] text-ink-muted">เก็บคนละ</span>
            <span className="font-semibold">{target ? formatMoney(target) : "ไม่ตั้งยอด"}</span>
          </span>
          <button type="button" className={rowButton} onClick={() => show("target")} aria-label="แก้ยอดเก็บคนละ">
            แก้ไข
          </button>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3 border-t border-line-soft py-2">
        <span className="flex min-w-0 flex-col">
          <span className="text-[13px] text-ink-muted">คนถือกอง</span>
          <span className="truncate font-semibold">{holderName}</span>
        </span>
        {unused ? (
          <button type="button" className={rowButton} onClick={() => show("holder")} aria-label="เปลี่ยนคนถือกอง">
            เปลี่ยน
          </button>
        ) : null}
      </div>
      {unused ? (
        <div className="border-t border-line-soft pt-3">
          <Button variant="danger-outline" block icon={<Icon name="trash" size={18} />} onClick={() => show("delete")}>
            ลบกองกลาง
          </Button>
        </div>
      ) : (
        <p className="m-0 border-t border-line-soft pt-2.5 text-xs leading-normal text-ink-muted">
          เปลี่ยนคนถือกองหรือลบกองไม่ได้แล้ว เพราะมีรายการเงินลงกองหรือค่าใช้จ่ายจากกองแล้ว
        </p>
      )}

      <BottomSheet
        open={sheet === "target"}
        onClose={() => {
          dismiss();
          setSheet(null);
        }}
        title="เก็บคนละเท่าไร"
        caption="กองกลาง"
        footer={
          <div className="flex flex-col gap-2">
            {sheet === "target" && error ? <ErrorText>{error}</ErrorText> : null}
            <Button size="lg" block onClick={saveTarget} disabled={pending} aria-busy={pending || undefined}>
              {pending ? "กำลังบันทึก…" : "บันทึก"}
            </Button>
            <Button variant="soft" block onClick={() => setSheet(null)}>
              ยกเลิก
            </Button>
          </div>
        }
      >
        <MoneyField label="เก็บคนละ (บาท)" value={targetText} onChange={setTargetText} describedBy="target-edit-hint" />
        <p id="target-edit-hint" className="m-0 text-xs leading-normal text-ink-muted">
          เว้นว่างไว้ถ้าไม่ตั้งยอด ยอดนี้ใช้ดูว่าใครยังลงเงินไม่ครบเท่านั้น ไม่ใช่หนี้
        </p>
      </BottomSheet>

      <BottomSheet
        open={sheet === "holder"}
        onClose={() => {
          dismiss();
          setSheet(null);
        }}
        title="เปลี่ยนคนถือกอง"
        caption="กองกลาง"
        footer={
          <div className="flex flex-col gap-2">
            {sheet === "holder" && error ? <ErrorText>{error}</ErrorText> : null}
            <Button size="lg" block onClick={saveHolder} disabled={pending} aria-busy={pending || undefined}>
              {pending ? "กำลังบันทึก…" : "บันทึก"}
            </Button>
            <Button variant="soft" block onClick={() => setSheet(null)}>
              ยกเลิก
            </Button>
          </div>
        }
      >
        <MemberPicker label="คนถือกอง" members={members} value={newHolder} onChange={setNewHolder} />
      </BottomSheet>

      <ConfirmDialog
        open={sheet === "delete"}
        title="ลบกองกลาง?"
        description="กองนี้ยังไม่มีรายการเงินลงกองหรือค่าใช้จ่าย ลบแล้วตั้งใหม่ได้ภายหลัง"
        confirmLabel="ลบกองกลาง"
        pending={pending}
        onConfirm={() => run(() => deleteGroupFund(tripId))}
        onCancel={() => {
          dismiss();
          setSheet(null);
        }}
      >
        {sheet === "delete" && error ? <ErrorText>{error}</ErrorText> : null}
      </ConfirmDialog>
    </Card>
  );
}

"use client";

import { useId, useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { fieldClass } from "@/components/ui/field";
import { addContribution } from "@/lib/api/group-fund-actions";
import type { ID } from "@/lib/api/types";
import { formatMoney } from "@/lib/money/format";
import { parseBahtInput, satangToInput } from "@/lib/money/input";
import { ErrorText } from "./ErrorText";
import { MemberPicker, type PickerMember } from "./MemberPicker";
import { MoneyField } from "./MoneyField";
import { useFundAction } from "./use-fund-action";

export interface ContributeMember extends PickerMember {
  /** Still to put in to reach the target; null without a target. */
  lack: number | null;
}

const MAX_NOTE = 200;

/**
 * "รับเงินเข้ากอง": the Holder (or an owner) records money a Member put in. The sheet stays open on an error.
 * The page keeps this mounted after the Group Fund closes (`fundOpen` false): a sheet that was open stays open and says
 * the money was NOT recorded, instead of vanishing like a successful save. Only the opening button goes away.
 */
export function ContributeButton({ tripId, members, target, fundOpen = true }: { tripId: ID; members: ContributeMember[]; target?: number; fundOpen?: boolean }) {
  const noteId = useId();
  const [open, setOpen] = useState(false);
  const [memberId, setMemberId] = useState<ID | null>(null);
  const [amountText, setAmountText] = useState("");
  const [note, setNote] = useState("");
  const { error, setError, dismiss, pending, run } = useFundAction();

  const close = () => {
    dismiss();
    setOpen(false);
  };

  const pick = (id: ID) => {
    setMemberId(id);
    const lack = members.find((m) => m.id === id)?.lack;
    setAmountText(lack ? satangToInput(lack) : "");
    setError("");
  };

  const show = () => {
    // Start with the first person who still lacks money (else the first), amount = what they lack.
    const first = members.find((m) => m.lack !== null && m.lack > 0) ?? members[0];
    setNote("");
    if (first) pick(first.id);
    setOpen(true);
  };

  const save = () => {
    if (!fundOpen) return;
    const amount = parseBahtInput(amountText);
    if (!memberId) return setError("เลือกคนที่ลงเงิน");
    if (amount === null || amount <= 0) return setError("ใส่จำนวนเงินมากกว่า 0");
    setError("");
    run(() => addContribution(tripId, { memberId, amount, note }), () => setOpen(false));
  };

  const lack = members.find((m) => m.id === memberId)?.lack;

  return (
    <>
      {fundOpen ? (
        <Button size="lg" block icon={<Icon name="plus" size={18} />} onClick={show}>
          รับเงินเข้ากอง
        </Button>
      ) : null}
      <BottomSheet
        open={open}
        onClose={close}
        title="รับเงินเข้ากอง"
        caption="กองกลาง"
        footer={
          <div className="flex flex-col gap-2">
            {!fundOpen ? (
              <ErrorText>
                กองกลางถูกปิดไปแล้ว เงินที่กรอกนี้ยังไม่ได้ถูกบันทึก{error ? ` · ${error}` : ""}
              </ErrorText>
            ) : error ? (
              <ErrorText>{error}</ErrorText>
            ) : null}
            {fundOpen ? (
              <Button size="lg" block onClick={save} disabled={pending} aria-busy={pending || undefined}>
                {pending ? "กำลังบันทึก…" : "บันทึกเงินลงกอง"}
              </Button>
            ) : null}
            <Button variant="soft" block onClick={close}>
              {fundOpen ? "ยกเลิก" : "ปิดหน้าต่างนี้"}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">ใครลงเงิน</span>
          <MemberPicker
            label="ใครลงเงิน"
            members={members}
            value={memberId}
            onChange={pick}
            hint={(id) => {
              const l = members.find((m) => m.id === id)?.lack;
              return l ? `ขาด ${formatMoney(l)}` : l === 0 ? "ครบแล้ว" : null;
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <MoneyField label="จำนวนเงิน (บาท)" value={amountText} onChange={setAmountText} describedBy="contribute-hint" />
          {lack !== null && lack !== undefined && target ? (
            <p id="contribute-hint" className="m-0 text-xs text-ink-muted">
              {lack > 0 ? `คนนี้ยังขาด ${formatMoney(lack)} จากยอดเก็บคนละ ${formatMoney(target)}` : "คนนี้ลงครบตามยอดเก็บคนละแล้ว"}
            </p>
          ) : (
            <span id="contribute-hint" className="sr-only">
              จำนวนเงินที่คนนี้ลงเข้ากอง
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={noteId} className="text-sm font-semibold">
            โน้ต (ไม่บังคับ)
          </label>
          <input
            id={noteId}
            type="text"
            maxLength={MAX_NOTE}
            placeholder="เช่น โอนเข้าบัญชีแล้ว"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={fieldClass}
          />
        </div>
      </BottomSheet>
    </>
  );
}

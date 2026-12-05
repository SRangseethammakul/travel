"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { createGroupFund } from "@/lib/api/group-fund-actions";
import type { ID } from "@/lib/api/types";
import { parseBahtInput } from "@/lib/money/input";
import { ErrorText } from "./ErrorText";
import { MemberPicker, type PickerMember } from "./MemberPicker";
import { MoneyField } from "./MoneyField";
import { useFundAction } from "./use-fund-action";

/** No Group Fund yet (owner / editor): who holds the money, an optional target per person, and the button. */
export function GroupFundSetup({ tripId, members, meId }: { tripId: ID; members: PickerMember[]; meId: ID }) {
  const [holderId, setHolderId] = useState<ID | null>(members.some((m) => m.id === meId) ? meId : (members[0]?.id ?? null));
  const [target, setTarget] = useState("");
  const { error, setError, pending, run } = useFundAction();

  const submit = () => {
    const targetSatang = parseBahtInput(target);
    if (targetSatang === null) {
      setError("ใส่ยอดเก็บคนละเป็นตัวเลข");
      return;
    }
    if (!holderId) {
      setError("เลือกคนถือกอง");
      return;
    }
    setError("");
    run(() => createGroupFund(tripId, holderId, targetSatang > 0 ? targetSatang : null));
  };

  return (
    <main className="flex flex-col gap-5 px-5 pt-2 pb-8">
      <p className="m-0 text-sm leading-[1.6] text-ink-subtle">
        เก็บเงินจากทุกคนไว้กับคนถือกอง แล้วจ่ายค่าใช้จ่ายจากกองนี้ได้เลย ตอนจบทริปค่อยปิดกองเพื่อคืนเงินที่เหลือ (แอปนี้แค่จดไว้ ไม่ได้ถือเงินจริง)
      </p>
      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-sm font-semibold">ใครถือเงิน</h2>
        <MemberPicker label="ใครถือเงิน" members={members} value={holderId} onChange={setHolderId} />
      </section>
      <div className="flex flex-col gap-1.5">
        <MoneyField label="เก็บคนละ (ไม่บังคับ)" value={target} onChange={setTarget} describedBy="target-hint" />
        <p id="target-hint" className="m-0 text-xs leading-normal text-ink-muted">
          ใช้ดูว่าใครยังลงเงินไม่ครบเท่านั้น ไม่ใช่หนี้
        </p>
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button size="lg" block onClick={submit} disabled={pending} aria-busy={pending || undefined} className="h-[54px]">
        {pending ? "กำลังตั้งกอง…" : "ตั้งกองกลาง"}
      </Button>
    </main>
  );
}

"use client";

import { useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { IconButton } from "@/components/ui/IconButton";
import { Money } from "@/components/ui/Money";
import { removeContribution } from "@/lib/api/group-fund-actions";
import type { ColorKey, GroupFundContribution, ID } from "@/lib/api/types";
import { formatTimestamp } from "@/lib/date";
import { formatMoney } from "@/lib/money/format";
import { ErrorText } from "./ErrorText";
import { useFundAction } from "./use-fund-action";

export interface PersonInfo {
  name: string;
  color: ColorKey;
  avatarUrl?: string;
  /** Left the Trip: the backend always refuses to delete their contributions. */
  removed?: boolean;
}

/** Contribution history, newest first. Only a manager of an open Group Fund can delete (after a confirmation). */
export function ContributionList({
  tripId,
  contributions,
  people,
  canDelete,
}: {
  tripId: ID;
  contributions: GroupFundContribution[];
  people: Record<ID, PersonInfo>;
  canDelete: boolean;
}) {
  const [target, setTarget] = useState<GroupFundContribution | null>(null);
  const { error, setError, dismiss, pending, run } = useFundAction();
  const ordered = [...contributions].reverse();
  const nameOf = (id: ID) => people[id]?.name ?? "สมาชิกที่ออกไปแล้ว";

  const confirm = () => {
    if (!target) return;
    run(
      () => removeContribution(tripId, target.id),
      () => setTarget(null),
    );
  };

  return (
    <>
      {ordered.length ? (
        <ul className="m-0 flex list-none flex-col overflow-hidden rounded-tile bg-surface p-0">
          {ordered.map((c) => {
            const p = people[c.memberId];
            return (
              <li
                key={c.id}
                className="flex items-center gap-3 border-b border-line-soft py-2.5 pr-2 pl-3.5 last:border-b-0"
              >
                {p ? (
                  <Avatar
                    name={p.name}
                    color={p.color}
                    src={p.avatarUrl}
                    size="sm"
                  />
                ) : (
                  <Avatar name="?" color="gray" size="sm" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">
                    {nameOf(c.memberId)}
                  </span>
                  <span className="text-xs text-ink-muted">
                    {formatTimestamp(c.createdAt)} · บันทึกโดย{" "}
                    {nameOf(c.recordedBy)}
                  </span>
                  {c.note ? (
                    <span className="text-xs text-ink-subtle [overflow-wrap:anywhere]">
                      {c.note}
                    </span>
                  ) : null}
                </span>
                <Money
                  value={c.amount}
                  className="shrink-0 text-[15px] font-semibold text-primary"
                />
                {canDelete && !p?.removed ? (
                  <IconButton
                    icon="trash"
                    label={`ลบเงินลงกองของ ${nameOf(c.memberId)} ${formatMoney(c.amount)}`}
                    variant="muted"
                    onClick={() => {
                      setError("");
                      setTarget(c);
                    }}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 rounded-card bg-surface px-4 py-4 text-sm text-ink-muted">
          ยังไม่มีใครลงเงินเข้ากอง
        </p>
      )}
      {/* Rendered even when the list is empty: the last contribution may be deleted while this is open, and the message must stay. */}
      <ConfirmDialog
        open={target !== null}
        title="ลบรายการเงินลงกอง?"
        description={
          target
            ? `${nameOf(target.memberId)} ${formatMoney(target.amount)} จะถูกหักออกจากยอดในกอง`
            : ""
        }
        confirmLabel="ลบรายการ"
        pending={pending}
        onConfirm={confirm}
        onCancel={() => {
          dismiss();
          setTarget(null);
        }}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
      </ConfirmDialog>
    </>
  );
}

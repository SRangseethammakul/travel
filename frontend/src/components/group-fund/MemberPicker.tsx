"use client";

import { Avatar } from "@/components/ui/Avatar";
import type { ColorKey, ID } from "@/lib/api/types";
import { cn } from "@/lib/cn";

export interface PickerMember {
  id: ID;
  name: string;
  color: ColorKey;
  avatarUrl?: string;
}

/** Pick one Member (Fund Holder, who put money in): the same tiles as "จ่ายโดย" in the expense form. */
export function MemberPicker({
  label,
  members,
  value,
  onChange,
  hint,
}: {
  label: string;
  members: PickerMember[];
  value: ID | null;
  onChange: (id: ID) => void;
  /** Small line under a tile's name (e.g. what they still lack). */
  hint?: (id: ID) => string | null;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-4 gap-2 sm:grid-cols-6">
      {members.map((m) => {
        const on = value === m.id;
        const small = hint?.(m.id);
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(m.id)}
            className={cn(
              "flex min-h-[84px] min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-[1.5px] px-1 py-2.5 text-ink transition-colors duration-150",
              on ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-line-strong",
            )}
          >
            <Avatar name={m.name} color={m.color} src={m.avatarUrl} size="md" />
            <span className="max-w-full truncate text-[13px] font-semibold">{m.name}</span>
            {small ? <span className="max-w-full truncate text-[11px] text-ink-muted">{small}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

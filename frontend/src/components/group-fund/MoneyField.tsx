"use client";

import { useId } from "react";
import { formatBahtInput } from "@/lib/money/input";

/** A baht amount field with a visible label (the same input as the transfer amount: digits, thousands separators, 2 decimals). */
export function MoneyField({
  label,
  value,
  onChange,
  describedBy,
  placeholder = "0",
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  describedBy?: string;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex h-12 items-center gap-1.5 rounded-icon border border-line-strong bg-surface px-3.5 focus-within:border-primary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
        <span aria-hidden="true" className="text-base text-ink-muted">
          ฿
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          aria-describedby={describedBy}
          onChange={(e) => onChange(formatBahtInput(e.target.value))}
          className="min-w-0 flex-1 border-0 bg-transparent p-0 font-display text-lg font-semibold text-ink tabular-nums outline-none placeholder:text-line-strong focus-visible:outline-none"
        />
      </div>
    </div>
  );
}

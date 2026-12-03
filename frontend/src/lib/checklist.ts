/**
 * Checklist helpers (pure). Starter items are created by the backend.
 */
import type { ChecklistItem } from "@/lib/api/types";
import { daysBetween, formatDayMonthShort, type ISODate } from "@/lib/date";

/** Category for items people type themselves or pick from suggestions. */
export const CUSTOM_CATEGORY = "เพิ่มเอง";

export interface ChecklistGroup {
  category: string;
  items: ChecklistItem[];
}

/** Items grouped by category in order of first appearance; "เพิ่มเอง" always last. */
export function groupChecklist(items: readonly ChecklistItem[]): ChecklistGroup[] {
  const groups = new Map<string, ChecklistItem[]>();
  for (const item of items) {
    const list = groups.get(item.category) ?? [];
    list.push(item);
    groups.set(item.category, list);
  }
  return [...groups]
    .map(([category, list]) => ({ category, items: list }))
    .sort((a, b) => Number(a.category === CUSTOM_CATEGORY) - Number(b.category === CUSTOM_CATEGORY));
}

const normalize = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/** Suggestions not already on the list (compared ignoring case and extra spaces). */
export function remainingSuggestions(suggestions: readonly string[], items: readonly Pick<ChecklistItem, "text">[]): string[] {
  const have = new Set(items.map((i) => normalize(i.text)));
  return suggestions.filter((s) => !have.has(normalize(s)));
}

export const MAX_CHECKLIST_TEXT = 120;
/** Same limit as the backend's `category` field. */
export const MAX_CHECKLIST_CATEGORY = 50;

/** A typed category name: an existing one if it matches (ignoring case and extra spaces), else the cleaned name. */
export function matchCategory(name: string, categories: readonly string[]): string {
  const clean = name.trim().replace(/\s+/g, " ");
  return categories.find((c) => normalize(c) === normalize(clean)) ?? clean;
}

export type DueState = "upcoming" | "today" | "overdue" | "done";

export interface DueLabel {
  state: DueState;
  /** "ภายใน 5 ธ.ค." / "วันนี้" / "เลยกำหนด 5 ธ.ค." */
  label: string;
}

/**
 * State and label of an item's Due Date, or null when it has none.
 * Overdue = not done and before `today`; it is computed, never stored.
 * A date outside `today`'s year gets the Buddhist year.
 */
export function dueLabel(item: Pick<ChecklistItem, "done" | "dueDate">, today: ISODate): DueLabel | null {
  if (!item.dueDate) return null;
  const date = formatDayMonthShort(item.dueDate, item.dueDate.slice(0, 4) !== today.slice(0, 4));
  if (item.done) return { state: "done", label: `ภายใน ${date}` };
  const diff = daysBetween(today, item.dueDate);
  if (diff < 0) return { state: "overdue", label: `เลยกำหนด ${date}` };
  if (diff === 0) return { state: "today", label: "วันนี้" };
  return { state: "upcoming", label: `ภายใน ${date}` };
}

/** Unfinished items that are overdue / due today. */
export function countDue(items: readonly Pick<ChecklistItem, "done" | "dueDate">[], today: ISODate): { overdue: number; today: number } {
  const out = { overdue: 0, today: 0 };
  for (const item of items) {
    const due = dueLabel(item, today);
    if (due?.state === "overdue") out.overdue++;
    else if (due?.state === "today") out.today++;
  }
  return out;
}

/** Years from here on are almost certainly a Buddhist year typed by mistake (2569 for 2026). */
export const MAX_DUE_YEAR = 2399;
export const DUE_YEAR_MESSAGE = "ใส่ปีเป็น ค.ศ. เช่น 2026 แทน 2569";

/**
 * Message when a `YYYY-MM-DD` value from a date input has a year above 2399
 * (including 5+ digit years the input can produce), else null. Other shapes are left to the caller.
 */
export function dueDateYearError(value: string): string | null {
  const m = /^[+-]?(\d+)-\d{2}-\d{2}$/.exec(value);
  if (!m) return null;
  return Number(m[1]) > MAX_DUE_YEAR ? DUE_YEAR_MESSAGE : null;
}

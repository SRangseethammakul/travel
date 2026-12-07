import type { ID, PlanItem } from "@/lib/api/types";

/**
 * Dragging a Place item to a new slot in one day of the Planner. The plan has no order
 * field: a day is sorted by time (untimed last, then insertion order), so a new order can
 * only be kept by giving the moved item a new time. Only the moved item changes, so an
 * editor never retimes someone else's item. Transit items never move; their ticket times
 * are fixed bounds. A Hop describes travel to the next stop, so every Hop whose next stop
 * changes with the move is stale (`staleHopIds`).
 */
export type PlanReorder =
  | { kind: "ok"; itemId: ID; oldTime: string | null; newTime: string | null; staleHopIds: ID[] }
  | { kind: "blocked"; reason: string };

const DAY_END = 23 * 60 + 55;
const STEP = 60;

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const hhmm = (at: string) => at.slice(11, 16);

/** The Planner's sort key: a Transit by its departure, an untimed visit last. */
const sortKey = (item: PlanItem) => (item.kind === "transit" ? hhmm(item.departAt) : (item.time ?? "99:99"));

/** Earliest time an item placed after `item` may start: a Transit's arrival when it lands the same day. */
function boundAfter(item: PlanItem): string | null {
  if (item.kind === "place") return item.time;
  return item.arriveAt.slice(0, 10) === item.departAt.slice(0, 10) ? hhmm(item.arriveAt) : hhmm(item.departAt);
}

/** Latest time an item placed before `item` may start. */
const boundBefore = (item: PlanItem): string | null => (item.kind === "place" ? item.time : hhmm(item.departAt));

/**
 * Where the moved item lands under the real sort (day, time, insertion order). `items` are
 * one day already in that order, so among equal times their index stands in for insertion order.
 */
function landsAt(items: readonly PlanItem[], from: number, time: string | null): number {
  const rows = items.map((item, i) => ({ i, key: i === from ? (time ?? "99:99") : sortKey(item) }));
  rows.sort((a, b) => a.key.localeCompare(b.key) || a.i - b.i);
  return rows.findIndex((r) => r.i === from);
}

/** Items with a Hop whose next stop (none for the last item) differs between `items` and the moved order. */
function staleHops(items: readonly PlanItem[], from: number, to: number): ID[] {
  const moved = items.filter((_, i) => i !== from);
  moved.splice(to, 0, items[from]);
  const nextOf = (list: readonly PlanItem[]) => new Map(list.map((item, i) => [item.id, list[i + 1]?.id ?? null]));
  const before = nextOf(items);
  const after = nextOf(moved);
  return items.filter((item) => item.travelToNext && before.get(item.id) !== after.get(item.id)).map((item) => item.id);
}

/** Moves `items[from]` to index `to` (array-move semantics) and says what time keeps it there. */
export function planReorder(items: readonly PlanItem[], from: number, to: number): PlanReorder {
  const moved = items[from];
  if (!moved || to < 0 || to >= items.length) return { kind: "blocked", reason: "ย้ายไปตำแหน่งนี้ไม่ได้" };
  if (moved.kind !== "place") return { kind: "blocked", reason: "ตั๋วเดินทางย้ายลำดับไม่ได้ เวลาตามตั๋ว" };
  // Nothing is saved, so the order (and every Hop) stays as it is.
  const unchanged: PlanReorder = { kind: "ok", itemId: moved.id, oldTime: moved.time, newTime: moved.time, staleHopIds: [] };
  if (from === to) return unchanged;

  const rest = items.filter((_, i) => i !== from);
  const before = rest.slice(0, to);
  const after = rest.slice(to);
  const prevItem = before.findLast((i) => boundAfter(i) !== null);
  const nextItem = after.find((i) => boundBefore(i) !== null);
  if (!prevItem && !nextItem) return { kind: "blocked", reason: "ใส่เวลาก่อนจึงจะเรียงลำดับได้" };
  // Untimed items always sort last, so nothing can be placed after one of them.
  if (before.some((i) => boundAfter(i) === null)) {
    return { kind: "blocked", reason: "รายการที่ยังไม่มีเวลาอยู่ท้ายวันเสมอ ใส่เวลาให้รายการนั้นก่อนจึงจะเรียงลำดับได้" };
  }

  const prev = prevItem ? toMinutes(boundAfter(prevItem)!) : null;
  const next = nextItem ? toMinutes(boundBefore(nextItem)!) : null;
  const t = moved.time ? toMinutes(moved.time) : null;
  if (t !== null && (prev === null || prev <= t) && (next === null || t <= next) && landsAt(items, from, moved.time) === to) return unchanged;

  let newMinutes: number;
  if (prev !== null && next !== null) {
    const mid = Math.round((prev + next) / 2 / 5) * 5;
    const firstSlot = Math.floor(prev / 5) * 5 + 5;
    newMinutes = mid > prev && mid < next ? mid : firstSlot;
    if (newMinutes >= next) {
      return { kind: "blocked", reason: `ไม่มีช่วงเวลาว่างระหว่าง ${toTime(prev)} กับ ${toTime(next)} แก้เวลาเองในเมนู ⋯` };
    }
  } else if (prev !== null) {
    newMinutes = Math.min(prev + STEP, DAY_END);
    if (newMinutes <= prev) return { kind: "blocked", reason: `ไม่มีเวลาหลัง ${toTime(prev)} ในวันนี้แล้ว แก้เวลาเองในเมนู ⋯` };
  } else {
    newMinutes = Math.max(next! - STEP, 0);
    if (newMinutes >= next!) return { kind: "blocked", reason: `ไม่มีเวลาก่อน ${toTime(next!)} ในวันนี้แล้ว แก้เวลาเองในเมนู ⋯` };
  }

  const newTime = toTime(newMinutes);
  if (landsAt(items, from, newTime) !== to) return { kind: "blocked", reason: "ย้ายไปตำแหน่งนี้ไม่ได้ แก้เวลาเองในเมนู ⋯" };
  return { kind: "ok", itemId: moved.id, oldTime: moved.time, newTime, staleHopIds: staleHops(items, from, to) };
}

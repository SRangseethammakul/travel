"use client";

import { createContext, useContext, useId, useRef, useState, useTransition, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { saveHop, updateVisitAction } from "@/lib/api/plan-actions";
import type { ID, PlanItem } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { showFlash } from "@/lib/flash-client";
import { hopText } from "@/lib/plan";
import { planReorder } from "@/lib/plan-reorder";

/** What a draggable row needs besides its Plan Item. */
export interface ReorderMeta {
  name: string;
  /** A hotel's day follows its stay dates, so only its time is saved. */
  isStay: boolean;
}

interface Drag {
  id: ID;
  /** Pointer travel in page pixels (follows the page while it auto-scrolls). */
  dy: number;
  /** Drop slot, array-move index. */
  to: number;
}

interface Confirm {
  itemId: ID;
  oldTime: string | null;
  newTime: string | null;
  /** Items whose Hop no longer leads to their next stop. */
  staleHopIds: ID[];
}

interface ReorderContext {
  view: ID[];
  drag: Drag | null;
  confirm: Confirm | null;
  /** Hops the open confirm sheet will remove, faded in the preview. */
  clearing: ID[];
  busy: boolean;
  hintId: string;
  register: (id: ID, el: HTMLLIElement | null) => void;
  start: (id: ID, e: PointerEvent<HTMLButtonElement>) => void;
  move: (e: PointerEvent<HTMLButtonElement>) => void;
  end: (e: PointerEvent<HTMLButtonElement>) => void;
  cancel: () => void;
  step: (id: ID, by: -1 | 1) => void;
}

const Ctx = createContext<ReorderContext | null>(null);
const useReorder = () => useContext(Ctx);

/** Pixels the pointer must travel before a press on the handle becomes a drag. */
const SLOP = 4;
/** Auto-scroll zones: under the top edge and above the fixed tab bar. */
const TOP_EDGE = 72;
const BOTTOM_EDGE = 140;

interface Gesture {
  id: ID;
  from: number;
  pointerId: number;
  startY: number;
  lastClientY: number;
  moved: boolean;
  /** Page-y of the dragged row's centre at the start. */
  center: number;
  /** The other rows in order (page-y), to find the drop slot and draw the line. */
  others: { top: number; bottom: number; center: number }[];
  listTop: number;
  raf: number;
}

/**
 * One day of the Planner as a reorderable list. Order comes only from time, so a drop works
 * out the moved item's new time (lib/plan-reorder) and asks before saving it. Pointer events
 * (touch and mouse) on a handle in the time column; Arrow Up / Down on the handle for keyboards.
 * A Hop that would lead to a different stop after the move is removed with it, but only on
 * items the viewer may edit (`hopEditIds`); the others are named so their owner can fix them.
 */
export function ReorderList({
  tripId,
  items,
  meta,
  names,
  hopEditIds,
  children,
}: {
  tripId: ID;
  items: PlanItem[];
  meta: Record<ID, ReorderMeta>;
  /** Display name of every item of the day, for the list of stale Hops. */
  names: Record<ID, string>;
  hopEditIds: ID[];
  children: ReactNode;
}) {
  const ids = items.map((i) => i.id);
  const [order, setOrder] = useState<ID[] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [lineY, setLineY] = useState(0);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const hintId = useId();
  const rows = useRef(new Map<ID, HTMLLIElement>());
  const listRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);

  // A preview order only counts while it still holds the same items as the server's list.
  const view = order && order.length === ids.length && order.every((id) => ids.includes(id)) ? order : ids;
  const busy = pending || confirm !== null;
  const clearing = confirm ? confirm.staleHopIds.filter((id) => hopEditIds.includes(id)) : [];

  const drop = (from: number, to: number) => {
    if (from === to) return;
    const r = planReorder(items, from, to);
    if (r.kind === "blocked") {
      showFlash({ message: r.reason, tone: "error" });
      return;
    }
    if (r.newTime === r.oldTime && !r.staleHopIds.length) return;
    const next = ids.filter((_, i) => i !== from);
    next.splice(to, 0, ids[from]);
    setOrder(next);
    setError("");
    setConfirm(r);
  };

  const track = (g: Gesture) => {
    const dy = g.lastClientY + window.scrollY - g.startY;
    const center = g.center + dy;
    const to = g.others.filter((o) => o.center < center).length;
    const line = to === 0 ? g.others[0].top - 2 : g.others[to - 1].bottom - 4;
    setLineY(line - g.listTop);
    setDrag({ id: g.id, dy, to });
  };

  const scrollLoop = () => {
    const g = gesture.current;
    if (!g) return;
    const y = g.lastClientY;
    const bottom = window.innerHeight - BOTTOM_EDGE;
    const v = y < TOP_EDGE ? -Math.ceil((TOP_EDGE - y) / 6) : y > bottom ? Math.ceil((y - bottom) / 6) : 0;
    if (v && g.moved) {
      window.scrollBy(0, v);
      track(g);
    }
    g.raf = requestAnimationFrame(scrollLoop);
  };

  const stop = () => {
    const g = gesture.current;
    if (g) cancelAnimationFrame(g.raf);
    gesture.current = null;
    setDrag(null);
  };

  const ctx: ReorderContext = {
    view,
    drag,
    confirm,
    clearing,
    busy,
    hintId,
    register: (id, el) => {
      if (el) rows.current.set(id, el);
      else rows.current.delete(id);
    },
    start: (id, e) => {
      if (busy || gesture.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      const from = ids.indexOf(id);
      const self = rows.current.get(id);
      const list = listRef.current;
      if (from < 0 || !self || !list) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const sy = window.scrollY;
      const box = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { top: r.top + sy, bottom: r.bottom + sy, center: (r.top + r.bottom) / 2 + sy };
      };
      const others = ids.filter((x) => x !== id).flatMap((x) => {
        const el = rows.current.get(x);
        return el ? [box(el)] : [];
      });
      if (others.length !== ids.length - 1) return;
      gesture.current = {
        id,
        from,
        pointerId: e.pointerId,
        startY: e.clientY + sy,
        lastClientY: e.clientY,
        moved: false,
        center: box(self).center,
        others,
        listTop: list.getBoundingClientRect().top + sy,
        raf: 0,
      };
      gesture.current.raf = requestAnimationFrame(scrollLoop);
    },
    move: (e) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.pointerId) return;
      g.lastClientY = e.clientY;
      if (!g.moved && Math.abs(e.clientY + window.scrollY - g.startY) < SLOP) return;
      g.moved = true;
      track(g);
    },
    end: (e) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.pointerId) return;
      const to = g.moved ? g.others.filter((o) => o.center < g.center + (e.clientY + window.scrollY - g.startY)).length : g.from;
      stop();
      drop(g.from, to);
    },
    cancel: stop,
    step: (id, by) => {
      if (busy) return;
      const from = ids.indexOf(id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= ids.length) return;
      drop(from, to);
    },
  };

  const close = () => {
    setConfirm(null);
    setOrder(null);
    setError("");
  };
  const save = () => {
    if (!confirm) return;
    const item = items.find((i) => i.id === confirm.itemId);
    if (!item || item.kind !== "place") return;
    const { name, isStay } = meta[item.id];
    const retime = confirm.newTime !== confirm.oldTime;
    startTransition(async () => {
      if (retime) {
        const r = await updateVisitAction(tripId, item.id, item.day, { day: isStay ? null : item.day, time: confirm.newTime ?? "", note: item.note });
        if (r?.error) {
          setError(r.error);
          return;
        }
      }
      let hopError = "";
      for (const id of clearing) {
        const r = await saveHop(tripId, id, null);
        if (r?.error) hopError ||= r.error;
      }
      // After an await, updates must be marked again so the preview clears together with the refreshed list.
      startTransition(close);
      const done = retime ? `ปรับเวลา ${name} เป็น ${confirm.newTime} แล้ว` : `ย้าย ${name} แล้ว`;
      if (hopError) showFlash({ message: `${done} แต่ลบวิธีไปต่อไม่สำเร็จ: ${hopError}`, tone: "error" });
      else showFlash({ message: clearing.length ? `${done} และลบวิธีไปต่อที่ไม่ตรงแล้ว` : done });
    });
  };

  // Live preview of the drop while dragging: the new time, or why it can't go there.
  const from = drag ? ids.indexOf(drag.id) : -1;
  const preview = drag && drag.to !== from ? planReorder(items, from, drag.to) : null;
  const name = confirm ? (meta[confirm.itemId]?.name ?? "") : "";
  const retime = confirm ? confirm.newTime !== confirm.oldTime : false;
  const staleHops = (confirm?.staleHopIds ?? []).flatMap((id) => {
    const hop = items.find((i) => i.id === id)?.travelToNext;
    return hop ? [{ id, text: `${names[id] ?? ""} (${hopText(hop)})`, canClear: hopEditIds.includes(id) }] : [];
  });

  return (
    <Ctx.Provider value={ctx}>
      <div ref={listRef} className={cn("relative", drag && "select-none")}>
        {children}
        {drag && preview ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-30 flex items-center" style={{ top: lineY }}>
            <span className={cn("ml-[18px] size-3 shrink-0 rounded-full border-[2.5px] bg-surface", preview.kind === "ok" ? "border-primary" : "border-danger")} />
            <span className={cn("h-0.5 flex-1", preview.kind === "ok" ? "bg-primary" : "bg-danger")} />
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", preview.kind === "ok" ? "bg-primary text-surface" : "bg-danger text-surface")}>
              {preview.kind === "ok" ? `เวลา ${preview.newTime}` : "วางตรงนี้ไม่ได้"}
            </span>
          </div>
        ) : null}
      </div>
      <p id={hintId} className="sr-only">
        ลากปุ่มเวลา หรือกดลูกศรขึ้นลง เพื่อย้ายลำดับ
      </p>
      <ConfirmDialog
        open={confirm !== null}
        tone="primary"
        title={retime ? "ปรับเวลาให้ตรงลำดับใหม่?" : "ยืนยันลำดับใหม่?"}
        description={
          !retime
            ? `ย้าย ${name} ไปลำดับใหม่`
            : confirm?.oldTime
              ? `เวลา ${confirm.oldTime} ของ ${name} ไม่ตรงกับลำดับใหม่ จะเปลี่ยนเป็น ${confirm.newTime}`
              : `${name} ยังไม่มีเวลา จะใส่เวลา ${confirm?.newTime ?? ""} ให้ตรงกับลำดับใหม่`
        }
        confirmLabel={retime ? "ปรับเวลา" : "ยืนยัน"}
        pending={pending}
        onConfirm={save}
        onCancel={close}
      >
        {staleHops.length ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {staleHops.map((h) => (
              <li key={h.id} className="flex items-start gap-2 rounded-chip bg-interest-soft px-3 py-2 text-[13px] leading-[1.5] text-interest-ink">
                <Icon name="route" size={14} className="mt-[3px] shrink-0" />
                <span>
                  {h.canClear
                    ? `ลบวิธีไปต่อของ ${h.text} เพราะที่ถัดไปเปลี่ยน`
                    : `วิธีไปต่อของ ${h.text} จะไม่ตรงเพราะที่ถัดไปเปลี่ยน (ต้องให้เจ้าของรายการแก้)`}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 rounded-chip bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger-ink">
            {error}
          </p>
        ) : null}
      </ConfirmDialog>
    </Ctx.Provider>
  );
}

/** A Plan Item row (`<li>`): follows the preview order and lifts while dragged. */
export function ReorderRow({ id, children }: { id: ID; children: ReactNode }) {
  const c = useReorder();
  const idx = c ? c.view.indexOf(id) : -1;
  const lifted = c?.drag?.id === id;
  const clearing = c?.clearing.includes(id);
  return (
    <li
      ref={(el) => c?.register(id, el)}
      data-last={c && idx === c.view.length - 1 ? "" : undefined}
      data-lifted={lifted ? "" : undefined}
      style={{ order: idx + 1, transform: lifted ? `translateY(${c!.drag!.dy}px)` : undefined }}
      // While lifted, its rail and its hop to the next stop (which no longer applies) stay hidden.
      // A Hop the open confirm sheet will remove is struck through in the preview.
      className={cn(
        "group/row flex gap-3",
        lifted && "relative z-20 [&_article]:shadow-lift [&_article~*]:invisible",
        clearing && "[&_article~*]:line-through [&_article~*]:opacity-50",
      )}
    >
      {children}
    </li>
  );
}

/** Time column of a draggable row: the time plus a grip, one 48×48 handle. */
export function DragHandle({ id, name, time }: { id: ID; name: string; time: string | null }) {
  const c = useReorder();
  const proposed = c?.confirm?.itemId === id ? c.confirm.newTime : undefined;
  const shown = proposed ?? time;
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    c?.step(id, e.key === "ArrowUp" ? -1 : 1);
  };
  return (
    <button
      type="button"
      aria-label={`ย้ายลำดับ ${name} เวลา ${time ?? "ยังไม่ระบุ"}`}
      aria-describedby={c?.hintId}
      onPointerDown={(e) => c?.start(id, e)}
      onPointerMove={(e) => c?.move(e)}
      onPointerUp={(e) => c?.end(e)}
      onPointerCancel={() => c?.cancel()}
      onKeyDown={onKeyDown}
      className={cn(
        "mt-1.5 flex min-h-12 w-12 cursor-grab touch-none flex-col items-center gap-0.5 rounded-icon border-0 bg-transparent pt-2 pb-1 select-none",
        "text-ink transition-colors duration-150 hover:bg-surface active:cursor-grabbing active:bg-surface",
        c?.drag?.id === id && "cursor-grabbing bg-surface",
      )}
    >
      <span className={cn("font-display text-sm font-semibold tabular-nums", proposed !== undefined && "rounded-md bg-primary px-1 text-surface")}>{shown ?? "—"}</span>
      <Icon name="grip" size={14} className="text-ink-subtle" />
    </button>
  );
}

"use client";

import { useId, useState, useTransition } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { addChecklistItemAction, assignChecklistItem, removeChecklistItem, setChecklistDueDate, toggleChecklistItem } from "@/lib/api/checklist-actions";
import type { ChecklistScope, ColorKey, ID } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { CUSTOM_CATEGORY, dueDateYearError, MAX_CHECKLIST_CATEGORY, MAX_CHECKLIST_TEXT, matchCategory, type DueLabel } from "@/lib/checklist";
import { fieldClass } from "@/components/ui/field";

export interface ChecklistRow {
  id: ID;
  text: string;
  done: boolean;
  /** "เสร็จโดย Act" for ticked group items. */
  meta: string | null;
  assigneeId: ID | null;
  /** YYYY-MM-DD, or null when there is no Due Date. */
  dueDate: string | null;
  /** Label and state computed on the server (today in Asia/Bangkok). */
  due: DueLabel | null;
  canEdit: boolean;
  canTick: boolean;
}

export interface ChecklistPerson {
  id: ID;
  name: string;
  color: ColorKey;
  avatarUrl?: string;
}

interface ChecklistViewProps {
  tripId: ID;
  scope: ChecklistScope;
  groups: { category: string; items: ChecklistRow[] }[];
  /** Current Members: the assignee picker. */
  people: ChecklistPerson[];
  /** Removed Members who may still be an item's assignee: shown by name (` (ออกแล้ว)`), never offered in the picker. */
  removedPeople?: ChecklistPerson[];
  suggestions: string[];
  canAdd: boolean;
}

function dueTone(due: DueLabel | null) {
  if (!due) return "text-ink-muted";
  if (due.state === "overdue") return "text-danger";
  if (due.state === "today") return "text-todo";
  return "text-ink-muted";
}

function ErrorText({ children }: { children: string }) {
  return (
    <p role="alert" className="m-0 rounded-chip bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger-ink">
      {children}
    </p>
  );
}

/** Rows, suggestions and the add bar of one checklist scope. */
export function ChecklistView({ tripId, scope, groups, people, removedPeople = [], suggestions, canAdd }: ChecklistViewProps) {
  const inputId = useId();
  const categoryInputId = useId();
  const dateInputId = useId();
  const isGroup = scope === "group";
  const [draft, setDraft] = useState("");
  const [category, setCategory] = useState(CUSTOM_CATEGORY);
  // Existing categories first, "เพิ่มเอง" last — new items can join any of them.
  const categories = [...groups.map((g) => g.category).filter((c) => c !== CUSTOM_CATEGORY), CUSTOM_CATEGORY];
  const pickedCategory = categories.includes(category) ? category : CUSTOM_CATEGORY;
  // null = picking a chip; a string = typing a new category name.
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const creating = newCategory !== null;
  const targetCategory = creating ? matchCategory(newCategory, categories) : pickedCategory;
  const canSubmit = Boolean(draft.trim()) && (!creating || Boolean(targetCategory));
  const [assigning, setAssigning] = useState<ChecklistRow | null>(null);
  const [dating, setDating] = useState<ChecklistRow | null>(null);
  const [dateDraft, setDateDraft] = useState("");
  // Shown inside the open date sheet: the page-level error sits behind the dialog.
  const [dateError, setDateError] = useState("");
  const [removing, setRemoving] = useState<ChecklistRow | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const byId = new Map([...people, ...removedPeople].map((p) => [p.id, p]));

  const run = (fn: () => Promise<{ error: string } | null>, after?: () => void) =>
    startTransition(async () => {
      setError("");
      const result = await fn();
      if (result?.error) setError(result.error);
      else after?.();
    });

  const openDate = (it: ChecklistRow) => {
    setDateDraft(it.dueDate ?? "");
    setDateError("");
    setDating(it);
  };

  const saveDate = (value: string | null) => {
    if (!dating) return;
    const item = dating;
    const yearError = value === null ? null : dueDateYearError(value);
    if (yearError) {
      setDateError(yearError);
      return;
    }
    startTransition(async () => {
      setDateError("");
      const result = await setChecklistDueDate(tripId, item.id, value);
      if (result?.error) setDateError(result.error);
      else setDating(null);
    });
  };

  const add = (text: string, cat: string = CUSTOM_CATEGORY, after?: () => void) => {
    const clean = text.trim();
    if (!clean || !cat) return;
    run(() => addChecklistItemAction(tripId, scope, clean, cat), after);
  };

  return (
    <>
      <main className="flex flex-1 flex-col gap-4 px-5 pt-1 pb-4">
        {error ? <ErrorText>{error}</ErrorText> : null}

        {groups.length ? (
          groups.map((g) => (
            <section key={g.category} aria-label={g.category} className="flex flex-col gap-2">
              <h2 className="m-0 text-[13px] font-semibold text-ink-muted">{g.category}</h2>
              <ul className="m-0 flex list-none flex-col overflow-hidden rounded-tile bg-surface p-0">
                {g.items.map((it) => {
                  const who = it.assigneeId ? byId.get(it.assigneeId) : undefined;
                  // No date and cannot edit: nothing to show.
                  const dueShown = it.canEdit || it.due !== null;
                  return (
                    <li key={it.id} className="flex min-h-14 items-center gap-1 border-b border-line-soft pr-1.5 last:border-b-0">
                      <div className="relative flex min-w-0 flex-1 flex-col">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={it.done}
                          disabled={!it.canTick || pending}
                          onClick={() => run(() => toggleChecklistItem(tripId, it.id, !it.done))}
                          className={cn(
                            "flex w-full min-w-0 cursor-pointer border-0 bg-transparent pl-3.5 text-left text-ink disabled:cursor-default",
                            dueShown ? "min-h-[84px] flex-col pt-1.5" : "min-h-14 items-center py-1.5",
                          )}
                        >
                          <span className={cn("flex w-full min-w-0 items-center gap-3", dueShown && "flex-1")}>
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex size-6 shrink-0 items-center justify-center rounded-lg border-2 text-surface transition-colors duration-150",
                                it.done ? "border-primary bg-primary" : "border-disabled bg-surface",
                              )}
                            >
                              <Icon name="check" size={14} />
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-px">
                              <span className={cn("wrap-anywhere text-[15px] font-medium", it.done ? "text-ink-muted line-through" : "text-ink")}>{it.text}</span>
                              {it.meta ? <span className="wrap-anywhere text-xs text-ink-muted">{it.meta}</span> : null}
                            </span>
                          </span>
                          {dueShown ? (
                            // Invisible copy of the date label: it reserves exactly the room the absolutely placed label needs, so a wrapped label grows the row downward.
                            <span aria-hidden="true" className={cn("invisible block min-h-9 pl-9 text-xs font-semibold", it.canEdit ? "pb-1" : "pb-2")}>
                              {it.due?.label ?? (it.canEdit ? "+ กำหนดวัน" : "")}
                            </span>
                          ) : null}
                        </button>
                        {dueShown ? (
                          it.canEdit ? (
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              disabled={pending}
                              onClick={() => openDate(it)}
                              aria-label={it.due ? `วันกำหนดของ ${it.text}: ${it.due.label} แตะเพื่อเปลี่ยน` : `กำหนดวันของ ${it.text}`}
                              className={cn(
                                "absolute bottom-1 left-[50px] flex min-h-8 w-fit max-w-[calc(100%-50px)] cursor-pointer items-center border-0 bg-transparent p-0 text-left text-xs font-semibold before:absolute before:-inset-x-2 before:-inset-y-1.5 before:content-[''] hover:underline disabled:cursor-wait",
                                dueTone(it.due),
                              )}
                            >
                              {it.due?.label ?? "+ กำหนดวัน"}
                            </button>
                          ) : (
                            <span className={cn("pointer-events-none absolute bottom-2 left-[50px] max-w-[calc(100%-50px)] text-xs font-semibold", dueTone(it.due))}>{it.due?.label}</span>
                          )
                        ) : null}
                      </div>
                      {isGroup ? (
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          disabled={!it.canEdit || pending}
                          onClick={() => setAssigning(it)}
                          aria-label={`คนรับผิดชอบ: ${who?.name ?? "ยังไม่มีคนรับ"}${it.canEdit ? " แตะเพื่อเปลี่ยน" : ""}`}
                          className="relative flex min-h-9 max-w-[140px] shrink-0 cursor-pointer items-center gap-1 rounded-full border border-line bg-surface py-0 pr-2 pl-1 text-xs font-semibold text-ink-subtle before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hover:border-ink-muted disabled:cursor-default disabled:hover:border-line"
                        >
                          {who ? (
                            <Avatar name={who.name} color={who.color} src={who.avatarUrl} size="xs" />
                          ) : (
                            <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-full bg-disabled font-display text-[11px] font-semibold text-surface">
                              ?
                            </span>
                          )}
                          <span className="line-clamp-2 min-w-0 text-left leading-tight [overflow-wrap:anywhere]">{who?.name ?? "ใครรับ?"}</span>
                        </button>
                      ) : null}
                      {it.canEdit ? (
                        <button
                          type="button"
                          aria-label={`ลบ ${it.text}`}
                          disabled={pending}
                          onClick={() => setRemoving(it)}
                          className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border-0 bg-transparent text-ink-muted before:absolute before:-inset-1 before:content-[''] hover:bg-bg hover:text-danger"
                        >
                          <Icon name="close" size={14} />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        ) : (
          <p className="m-0 rounded-card bg-surface px-4 py-6 text-center text-sm text-ink-muted">
            {isGroup ? "ยังไม่มีรายการของกลุ่ม เพิ่มเองหรือกดจากรายการแนะนำ" : "ยังไม่มีรายการส่วนตัว เพิ่มของที่ต้องเตรียมได้เลย"}
          </p>
        )}

        {canAdd && suggestions.length ? (
          <section aria-labelledby="suggest-h" className="flex flex-col gap-2 rounded-tile bg-surface p-3.5">
            <h2 id="suggest-h" className="m-0 text-[13px] font-semibold">
              รายการแนะนำ
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={pending}
                  onClick={() => add(s)}
                  aria-label={`เพิ่ม ${s}`}
                  className="relative flex min-h-9 cursor-pointer items-center gap-1 rounded-full border border-dashed border-primary bg-primary-wash px-3 text-[13px] font-semibold text-primary-ink before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hover:bg-primary-soft disabled:cursor-wait"
                >
                  <Icon name="plus" size={12} />
                  {s}
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </main>

      {canAdd ? (
        <form
          className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-line bg-surface px-5 pt-3 pb-[calc(28px+env(safe-area-inset-bottom))]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSubmit) return;
            const cat = targetCategory;
            add(draft, cat, () => {
              setDraft("");
              setNewCategory(null);
              setCategory(cat);
            });
          }}
        >
          {creating ? (
            <div className="flex items-center gap-2">
              <label htmlFor={categoryInputId} className="sr-only">
                ชื่อหมวดใหม่
              </label>
              <input
                id={categoryInputId}
                autoFocus
                value={newCategory}
                maxLength={MAX_CHECKLIST_CATEGORY}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="ชื่อหมวดใหม่ เช่น ของฝาก"
                className="h-10 min-w-0 flex-1 rounded-full border border-dashed border-primary bg-primary-wash px-3.5 text-base font-semibold text-ink placeholder:font-normal placeholder:text-ink-muted"
              />
              <button
                type="button"
                aria-label="ยกเลิกหมวดใหม่"
                onClick={() => setNewCategory(null)}
                className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border-0 bg-transparent text-ink-muted before:absolute before:-inset-1 before:content-[''] hover:bg-bg hover:text-ink"
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          ) : (
            <div role="radiogroup" aria-label="เพิ่มเข้าหมวด" className="-mx-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none]">
              {categories.map((c) => {
                const on = c === pickedCategory;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setCategory(c)}
                    className={cn(
                      "flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors duration-150",
                      on ? "border-primary bg-primary-soft text-primary-ink" : "border-line bg-surface text-ink-subtle hover:border-ink-muted",
                    )}
                  >
                    {on ? <Icon name="check" size={12} /> : null}
                    {c}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setNewCategory("")}
                className="flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-dashed border-primary bg-primary-wash px-3 text-[13px] font-semibold whitespace-nowrap text-primary-ink hover:bg-primary-soft"
              >
                <Icon name="plus" size={12} />
                หมวดใหม่
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <label htmlFor={inputId} className="sr-only">
              เพิ่มรายการใหม่{targetCategory && targetCategory !== CUSTOM_CATEGORY ? ` ในหมวด ${targetCategory}` : ""}
            </label>
            <input
              id={inputId}
              value={draft}
              maxLength={MAX_CHECKLIST_TEXT}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={isGroup ? "เพิ่มรายการของกลุ่ม" : "เพิ่มของที่ต้องเตรียม"}
              className="h-[50px] min-w-0 flex-1 rounded-icon border border-line-strong bg-surface px-3.5 text-base text-ink placeholder:text-ink-muted"
            />
            <Button type="submit" disabled={!canSubmit || pending} aria-busy={pending || undefined} className="h-[50px] px-[18px]">
              เพิ่ม
            </Button>
          </div>
        </form>
      ) : null}

      <BottomSheet
        open={assigning !== null}
        onClose={() => setAssigning(null)}
        caption="คนรับผิดชอบ"
        title={assigning?.text ?? ""}
        footer={
          <Button variant="soft" block onClick={() => setAssigning(null)}>
            ยกเลิก
          </Button>
        }
      >
        <div role="radiogroup" aria-label="เลือกคนรับผิดชอบ" className="flex flex-col gap-2">
          {[null, ...people].map((p) => {
            const on = (assigning?.assigneeId ?? null) === (p?.id ?? null);
            return (
              <button
                key={p?.id ?? "none"}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={pending}
                onClick={() => assigning && run(() => assignChecklistItem(tripId, assigning.id, p?.id ?? null), () => setAssigning(null))}
                className={cn(
                  "flex min-h-[52px] cursor-pointer items-center gap-3 rounded-icon border-[1.5px] px-3.5 text-left text-[15px] font-semibold text-ink transition-colors duration-150 disabled:cursor-wait",
                  on ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-ink-muted",
                )}
              >
                {p ? (
                  <Avatar name={p.name} color={p.color} src={p.avatarUrl} size="sm" />
                ) : (
                  <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-disabled font-display text-[13px] font-semibold text-surface">
                    ?
                  </span>
                )}
                <span className="flex-1">{p?.name ?? "ยังไม่มีคนรับ"}</span>
                {on ? <Icon name="check" size={18} className="text-primary" /> : null}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      <BottomSheet
        open={dating !== null}
        onClose={() => setDating(null)}
        caption="วันกำหนดทำ"
        title={dating?.text ?? ""}
        footer={
          <div className="flex flex-col gap-2">
            <Button block disabled={!dateDraft || pending} aria-busy={pending || undefined} onClick={() => saveDate(dateDraft)}>
              บันทึก
            </Button>
            {dating?.dueDate ? (
              <Button variant="soft" block disabled={pending} onClick={() => saveDate(null)}>
                ล้างวันที่
              </Button>
            ) : null}
            <Button variant="soft" block disabled={pending} onClick={() => setDating(null)}>
              ยกเลิก
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-2">
          <label htmlFor={dateInputId} className="sr-only">
            วันที่กำหนดทำ
          </label>
          <input id={dateInputId} type="date" data-autofocus value={dateDraft} onChange={(e) => {
              setDateDraft(e.target.value);
              setDateError("");
            }}
            className={fieldClass}
          />
          {dateError ? <ErrorText>{dateError}</ErrorText> : null}
        </div>
      </BottomSheet>

      <ConfirmDialog
        open={removing !== null}
        title={`ลบ "${removing?.text ?? ""}"?`}
        description={isGroup ? "รายการนี้จะหายไปจากเช็คลิสต์ของทุกคนในทริป" : "รายการนี้จะหายไปจากเช็คลิสต์ส่วนตัวของคุณ"}
        confirmLabel="ลบรายการ"
        pending={pending}
        onConfirm={() => removing && run(() => removeChecklistItem(tripId, removing.id), () => setRemoving(null))}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}

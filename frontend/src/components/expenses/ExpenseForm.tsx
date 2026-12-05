"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Money } from "@/components/ui/Money";
import { NewPhotoPicker } from "@/components/photos/NewPhotoPicker";
import { Segmented } from "@/components/ui/Segmented";
import { fieldLabelClass, textareaClass } from "@/components/ui/field";
import { createExpense, saveExpense, saveStayExpense, saveTransitExpense } from "@/lib/api/expense-actions";
import { flashPhotoFailures, uploadExpensePhotoAction } from "@/lib/api/expense-photo-actions";
import type { ColorKey, ExpenseCategory, ID, PaymentMethod, SplitMode } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { lockedEditNotice } from "@/lib/expense-lock";
import { overspendWarning } from "@/lib/group-fund";
import { EXPENSE_CATEGORIES, MAX_NOTE, MAX_TITLE, PAYMENT_METHODS, type ExpenseDraft } from "@/lib/expense-draft";
import { expenseCategoryFormLabel, paymentMethodLabel, splitModeHint, splitModeLabel } from "@/lib/labels";
import { formatMoney } from "@/lib/money/format";
import { formatBahtInput, parseBahtInput, satangToInput } from "@/lib/money/input";
import { computeSplit, spreadRemaining, type SplitResult } from "@/lib/money/split";
import { CardNameField } from "./CardNameField";
import { slipLabel } from "@/utils/slip-label";
import { uploadPickedPhotos } from "@/utils/upload-photos";
import { SlipPicker } from "./SlipPicker";

export interface FormMember {
  id: ID;
  name: string;
  color: ColorKey;
  avatarUrl?: string;
  /**
   * Left the Trip but is on the Expense being edited, so the form keeps them (name already ends with ` (ออกแล้ว)`).
   * Never a choice: not counted, not added by "เลือกทุกคน", and the payer tile shows only while they are the payer.
   */
  removed?: boolean;
}

export interface ExpenseFormInitial {
  title: string;
  category: ExpenseCategory;
  payerId: ID;
  /** Paid from the Group Fund (edit of a Fund Expense, or chosen in the form). */
  fromGroupFund: boolean;
  method: PaymentMethod;
  cardName: string;
  date: string;
  amount: number; // satang, 0 = empty
  splitMode: SplitMode;
  participantIds: ID[];
  amounts: Record<ID, number>;
  weights: Record<ID, number>;
  note: string;
  /** Name of the slip already attached (edit only). */
  slipName: string | null;
}

/** The trip's Group Fund as the form needs it. */
export interface FormGroupFund {
  holderId: ID;
  holderName: string;
  status: "open" | "closed";
  /** Satang left in it (may be negative). */
  balance: number;
}

interface ExpenseFormProps {
  tripId: ID;
  expenseId: ID | null;
  members: FormMember[];
  trip: { startDate: string; endDate: string };
  initial: ExpenseFormInitial;
  /** The trip's Group Fund, if any. The "กองกลาง" tile shows while it is open, or when editing a Fund Expense. */
  groupFund?: FormGroupFund | null;
  /** Opened from AddTransit: the new expense is linked to this Transit card. */
  transitId?: ID;
  /** Opened from a hotel: the saved Expense is linked to that Place's stay. */
  stayPlaceId?: ID;
  /** Card names already used in this trip (group and my personal expenses). */
  usedCardNames?: string[];
  /** Edit only: removed Members whose figure on this Expense is not 0 (real names). Their money cannot change; a notice says so. */
  lockedNames?: string[];
}

/** `ids` sorted by their place in `order`; ids not in `order` keep their relative order at the end. */
const orderLike = (order: readonly ID[], ids: ID[]): ID[] => {
  const at = (id: ID) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return [...ids].sort((a, b) => at(a) - at(b));
};

const countPickable = (list: readonly FormMember[]) => list.reduce((n, m) => n + (m.removed ? 0 : 1), 0);

const methodIcon: Record<PaymentMethod, IconName> = { cash: "cash", promptpay: "transfer", card: "card", wallet: "wallet" };
const MODES: SplitMode[] = ["equal", "amount", "shares"];

const fieldClass =
  "h-12 w-full rounded-icon border border-line-strong bg-surface px-3.5 text-base text-ink placeholder:text-ink-muted/70 transition-colors hover:border-ink-muted focus-visible:border-primary";

/** AddExpense (page 4) and its edit mode: amount, title, category, payer, payment method and the split. */
export function ExpenseForm({ tripId, expenseId, members, trip, initial, groupFund = null, transitId, stayPlaceId, usedCardNames = [], lockedNames = [] }: ExpenseFormProps) {
  const ids = useId();
  const [amountText, setAmountText] = useState(satangToInput(initial.amount));
  const [title, setTitle] = useState(initial.title);
  const [category, setCategory] = useState(initial.category);
  const [payerId, setPayerId] = useState(initial.payerId);
  const [fund, setFund] = useState(initial.fromGroupFund);
  // Set when a save was refused because the Group Fund closed (or was deleted) meanwhile: the tile goes away, nothing typed is lost.
  const [fundGone, setFundGone] = useState(false);
  const payerSection = useRef<HTMLFieldSetElement>(null);
  const [method, setMethod] = useState(initial.method);
  const [cardName, setCardName] = useState(initial.cardName);
  const [date, setDate] = useState(initial.date);
  const [selected, setSelected] = useState<Set<ID>>(() => new Set(initial.participantIds));
  const [mode, setMode] = useState(initial.splitMode);
  const [custom, setCustom] = useState<Record<ID, string>>(() =>
    Object.fromEntries(Object.entries(initial.amounts).map(([id, v]) => [id, satangToInput(v)])),
  );
  const [weights, setWeights] = useState<Record<ID, number>>(initial.weights);
  // undefined = keep the existing slip, null = removed, File = newly picked (uploaded by the action).
  const [slip, setSlip] = useState<File | null | undefined>(undefined);
  const [note, setNote] = useState(initial.note);
  // New plain Expense only: photos picked before it exists, uploaded after it is saved.
  const [photos, setPhotos] = useState<File[]>([]);
  /** "2/5" while the picked photos upload after the save. */
  const [photoProgress, setPhotoProgress] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const withPhotos = !expenseId && !transitId && !stayPlaceId;

  const amount = parseBahtInput(amountText) ?? 0;
  // Kept in the stored share order (new people after): the leftover satang of an equal split goes to the first
  // listed share when the payer does not share, so a reordered list could move 1 satang and be refused for a removed Member.
  const participantIds = orderLike(initial.participantIds, members.filter((m) => selected.has(m.id)).map((m) => m.id));
  const n = participantIds.length;
  // Removed Members stay only because the Expense already names them; they are not counted as people in the trip.
  const pickableCount = countPickable(members);
  const amounts = useMemo(
    () => Object.fromEntries(Object.entries(custom).map(([id, text]) => [id, parseBahtInput(text) ?? 0])),
    [custom],
  );

  // For a Fund Expense the backend stores the Holder as payer, so the remainder satang goes where it goes for them.
  const onFund = fund && groupFund !== null && !fundGone;
  const showFundTile = groupFund !== null && !fundGone && (groupFund.status === "open" || initial.fromGroupFund);
  const effectivePayerId = onFund ? groupFund.holderId : payerId;
  // Editing a Fund Expense: what it already took from the fund is added back before checking the balance.
  const oldFundAmount = expenseId && initial.fromGroupFund ? initial.amount : 0;
  const overspend = onFund ? overspendWarning(groupFund.balance, amount, oldFundAmount) : null;

  const split: SplitResult | null = useMemo(() => {
    try {
      return computeSplit({ mode, total: amount, payerId: effectivePayerId, participantIds, amounts, weights });
    } catch {
      return null;
    }
  }, [mode, amount, effectivePayerId, participantIds, amounts, weights]);

  const shareOf = new Map(split?.shares.map((s) => [s.memberId, s.amount]));
  const totalWeight = participantIds.reduce((s, id) => s + (weights[id] ?? 1), 0);
  const nameOf = (id: ID | null) => members.find((m) => m.id === id)?.name ?? "";
  const ready = n > 0 && amount > 0;
  const balanced = !!split?.balanced;
  // After the Group Fund closed nobody is preselected as payer: saving waits until one is picked.
  const needPayer = !onFund && !payerId;
  const canSave = ready && balanced && !needPayer && title.trim().length > 0 && !pending;

  const saveLabel = !ready
    ? "ใส่จำนวนเงินและคนที่หาร"
    : needPayer
      ? "เลือกคนจ่ายก่อน"
      : !balanced
      ? "ยอดที่แบ่งยังไม่ตรง"
      : !title.trim()
        ? "ใส่ชื่อรายการ"
        : mode === "equal"
          ? `คนละ ${formatMoney(Math.floor(amount / n))}`
          : mode === "shares"
            ? `รวม ${totalWeight} ส่วน`
            : "แบ่งครบแล้ว";

  let status: { text: string; tone: string; spread: boolean } | null = null;
  if (split && mode === "amount" && amount > 0 && n > 0) {
    if (split.remaining === 0) status = { text: `แบ่งครบ ${formatMoney(amount)} พอดี`, tone: "bg-primary-soft text-primary-ink", spread: false };
    else if (split.remaining > 0) status = { text: `ยังเหลือ ${formatMoney(split.remaining)} ที่ยังไม่ได้แบ่ง`, tone: "bg-todo-soft text-todo", spread: true };
    else status = { text: `แบ่งเกินมา ${formatMoney(-split.remaining)}`, tone: "bg-danger-soft text-danger-ink", spread: false };
  } else if (split && mode === "equal" && split.roundingRemainder > 0) {
    const to = split.remainderTo === effectivePayerId ? (onFund ? "คนถือกอง" : "ผู้จ่าย") : nameOf(split.remainderTo);
    status = { text: `หารไม่ลงตัว เศษ ${formatMoney(split.roundingRemainder)} รวมไว้กับ${to}`, tone: "bg-bg text-ink-subtle", spread: false };
  }

  // The save was refused because the fund closed: bring "จ่ายโดย" (and its instruction) into view.
  useEffect(() => {
    if (!fundGone) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    payerSection.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, [fundGone]);

  const toggle = (id: ID) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const spread = () => {
    const next = spreadRemaining(amount, participantIds, amounts);
    setCustom((prev) => ({ ...prev, ...Object.fromEntries(participantIds.map((id) => [id, satangToInput(next[id] ?? 0)])) }));
  };


  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSave) return;
    setError("");
    const draft: ExpenseDraft = {
      title,
      category,
      payerId: effectivePayerId,
      fromGroupFund: onFund,
      method,
      cardName: method === "card" ? cardName : "",
      date,
      amount,
      splitMode: mode,
      participantIds,
      ...(mode === "amount" ? { amounts: Object.fromEntries(participantIds.map((id) => [id, amounts[id] ?? 0])) } : {}),
      ...(mode === "shares" ? { weights: Object.fromEntries(participantIds.map((id) => [id, weights[id] ?? 1])) } : {}),
      note,
      ...(slip !== undefined ? { slip: slip && { name: slip.name, mime: slip.type, size: slip.size } } : {}),
    };
    let slipForm: FormData | null = null;
    if (slip) {
      slipForm = new FormData();
      slipForm.append("slip", slip);
    }
    startTransition(async () => {
      if (withPhotos && photos.length) {
        // B29, then B31a per photo. The Expense stays saved when a photo fails: open its page, where photos can be added again.
        const created = await createExpense(tripId, draft, slipForm);
        if ("error" in created) {
          refused(created);
          return;
        }
        const failed = await uploadPickedPhotos(photos, (f) => uploadExpensePhotoAction(tripId, created.expenseId, f), setPhotoProgress);
        const base = `/trips/${encodeURIComponent(tripId)}/expenses`;
        if (failed) await flashPhotoFailures(failed);
        router.push(failed ? `${base}/${encodeURIComponent(created.expenseId)}` : base);
        return;
      }
      const result =
        transitId && !expenseId
          ? await saveTransitExpense(tripId, transitId, draft, slipForm)
          : stayPlaceId && !expenseId
            ? await saveStayExpense(tripId, stayPlaceId, draft, slipForm)
            : await saveExpense(tripId, expenseId, draft, slipForm);
      if (result?.error) refused(result);
    });
  };

  /** A refused save keeps every field. If the Group Fund is the reason, the Member picks who paid instead. */
  function refused(result: { error: string; code?: string }) {
    setError(result.error);
    if (result.code === "group_fund_closed" || result.code === "group_fund_not_found") {
      setFundGone(true);
      setFund(false);
      setPayerId("");
    }
  }

  const lockedNotice = expenseId ? lockedEditNotice(lockedNames) : null;
  const legend = "mb-2 p-0 text-sm font-semibold";

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-5 px-5 pt-1 pb-5">
        <div className="flex flex-col items-center gap-1.5 pt-4 pb-2">
          <label htmlFor={`${ids}-amount`} className="text-[13px] text-ink-muted">
            จำนวนเงิน (บาท)
          </label>
          <div className="flex items-baseline gap-1">
            <span aria-hidden="true" className="font-display text-[28px] font-semibold text-ink-muted">
              ฿
            </span>
            <input
              id={`${ids}-amount`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amountText}
              onChange={(e) => setAmountText(formatBahtInput(e.target.value))}
              className="w-full max-w-[220px] rounded-chip border-0 bg-transparent p-0 text-center font-display text-[44px] font-semibold text-ink tabular-nums placeholder:text-line-strong focus-visible:outline-offset-4"
            />
          </div>
        </div>

        {lockedNotice ? (
          <p className="m-0 rounded-chip bg-todo-soft px-3 py-2 text-[13px] leading-normal text-todo">{lockedNotice}</p>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-title`} className="text-sm font-semibold">
            รายการ
          </label>
          <input
            id={`${ids}-title`}
            type="text"
            maxLength={MAX_TITLE}
            placeholder="เช่น ยากินิคุหลังสถานี"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-date`} className="text-sm font-semibold">
            วันที่
          </label>
          <input
            id={`${ids}-date`}
            type="date"
            min={trip.startDate}
            max={trip.endDate}
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className={fieldClass}
          />
        </div>

        <fieldset className="m-0 flex flex-col border-0 p-0">
          <legend className={legend}>หมวดหมู่</legend>
          <div role="radiogroup" aria-label="หมวดหมู่" className="flex flex-wrap gap-2">
            {EXPENSE_CATEGORIES.map((c) => (
              <Chip key={c} kind="radio" tone="ink" selected={category === c} onClick={() => setCategory(c)}>
                {expenseCategoryFormLabel[c]}
              </Chip>
            ))}
          </div>
        </fieldset>

        <fieldset ref={payerSection} className="m-0 flex scroll-mt-3 flex-col border-0 p-0">
          <legend className={legend}>จ่ายโดย</legend>
          {fundGone ? (
            <p role="alert" className="m-0 mb-2 rounded-chip bg-todo-soft px-3 py-2 text-[13px] leading-normal font-semibold text-todo">
              ใช้กองกลางไม่ได้แล้ว (ปิดหรือถูกลบไปแล้ว) ยังไม่ได้บันทึก เลือกคนจ่ายแล้วกดบันทึกอีกครั้ง ข้อมูลที่กรอกไว้ยังอยู่ครบ
            </p>
          ) : null}
          <div role="radiogroup" aria-label="จ่ายโดย" className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {showFundTile ? (
              <button
                type="button"
                role="radio"
                aria-checked={fund}
                onClick={() => setFund(true)}
                className={cn(
                  "flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-[1.5px] px-1 py-2.5 text-ink transition-colors duration-150",
                  fund ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-surface">
                  <Icon name="wallet" size={18} />
                </span>
                <span className="max-w-full truncate text-[13px] font-semibold">กองกลาง</span>
              </button>
            ) : null}
            {members.map((m) => {
              const on = !onFund && payerId === m.id;
              if (m.removed && !on) return null;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setPayerId(m.id);
                    setFund(false);
                  }}
                  className={cn(
                    "flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-[1.5px] px-1 py-2.5 text-ink transition-colors duration-150",
                    on ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-line-strong",
                  )}
                >
                  <Avatar name={m.name} color={m.color} src={m.avatarUrl} size="md" />
                  <span className="line-clamp-2 max-w-full text-center text-[13px] leading-tight font-semibold [overflow-wrap:anywhere]">{m.name}</span>
                </button>
              );
            })}
          </div>
          {onFund ? (
            <div aria-live="polite" className="mt-2 flex flex-col gap-1.5">
              <p className="m-0 text-xs text-ink-muted">จ่ายจากกองกลาง · {groupFund.holderName} ถือกอง ไม่มีใครเป็นคนจ่าย</p>
              {overspend ? (
                <p className="m-0 rounded-chip border border-todo-line bg-todo-soft px-3 py-2 text-[13px] leading-normal font-semibold text-todo">{overspend.text}</p>
              ) : null}
            </div>
          ) : null}
        </fieldset>

        <fieldset className="m-0 flex flex-col border-0 p-0">
          <legend className={legend}>ช่องทางชำระเงิน</legend>
          <div role="radiogroup" aria-label="ช่องทางชำระเงิน" className="grid grid-cols-2 gap-2">
            {PAYMENT_METHODS.map((pm) => {
              const on = method === pm;
              return (
                <button
                  key={pm}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setMethod(pm)}
                  className={cn(
                    "flex min-h-[52px] cursor-pointer items-center gap-2.5 rounded-icon border-[1.5px] px-3 text-left text-sm font-semibold text-ink transition-colors duration-150",
                    on ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-line-strong",
                  )}
                >
                  <Icon name={methodIcon[pm]} size={22} className="shrink-0" />
                  {paymentMethodLabel[pm]}
                </button>
              );
            })}
          </div>

          {method === "card" ? <CardNameField value={cardName} onChange={setCardName} usedNames={usedCardNames} /> : null}

          <div className="mt-2.5">
            <SlipPicker
              label={`แนบ${slipLabel(method)} (ไม่บังคับ)`}
              noun={slipLabel(method)}
              value={slip ? { name: slip.name, size: slip.size } : slip === undefined && initial.slipName ? { name: initial.slipName } : null}
              onPick={setSlip}
              onRemove={() => setSlip(null)}
            />
          </div>
        </fieldset>

        <section aria-labelledby={`${ids}-split`} className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 id={`${ids}-split`} className="m-0 text-sm font-semibold">
              หารกับ ({n} คน)
            </h2>
            <button
              type="button"
              onClick={() => setSelected(new Set(members.filter((m) => !m.removed || selected.has(m.id)).map((m) => m.id)))}
              disabled={members.every((m) => m.removed || selected.has(m.id))}
              className="min-h-11 cursor-pointer rounded-chip border-0 bg-transparent px-2 text-sm font-semibold text-primary hover:text-primary-hover disabled:cursor-default disabled:text-ink-muted"
            >
              เลือกทุกคน
            </button>
          </div>
          <Segmented
            label="วิธีหาร"
            value={mode}
            onChange={setMode}
            options={MODES.map((m) => ({ value: m, label: splitModeLabel[m].label }))}
          />
          <p className="m-0 text-xs text-ink-muted">{splitModeHint(mode, onFund)}</p>
          {pickableCount === 1 ? (
            <div className="flex flex-col gap-1.5 rounded-tile border-[1.5px] border-todo-line bg-todo-soft p-3">
              <p className="m-0 text-[13px] leading-normal font-semibold text-todo">ในทริปมีแค่คุณคนเดียว ยังไม่มีใครให้หารด้วย</p>
              <p className="m-0 text-xs leading-normal text-ink-muted">เพิ่มชื่อเพื่อนก่อน แล้วกลับมาจดค่าใช้จ่ายนี้ (ถ้าจดต่อเลย ยอดจะเป็นของคุณคนเดียว)</p>
              <Link
                href={`/trips/${encodeURIComponent(tripId)}/members`}
                className="flex min-h-11 items-center self-start rounded-chip border border-todo-line bg-surface px-3.5 text-sm font-semibold text-todo no-underline hover:text-todo"
              >
                เพิ่มเพื่อนร่วมทริป
              </Link>
            </div>
          ) : null}

          <ul className="m-0 flex list-none flex-col overflow-hidden rounded-2xl border border-line p-0">
            {members.map((m) => {
              const on = selected.has(m.id);
              const share = shareOf.get(m.id) ?? 0;
              return (
                <li key={m.id} className="flex min-h-[60px] items-center gap-2 border-b border-line-soft bg-surface pr-3 last:border-b-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(m.id)}
                    className="flex min-h-[60px] min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent py-0 pr-0 pl-3.5 text-left text-ink"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-[22px] shrink-0 items-center justify-center rounded-[7px] border-2 text-surface transition-colors duration-150",
                        on ? "border-primary bg-primary" : "border-disabled bg-surface",
                      )}
                    >
                      {on ? <Icon name="check" size={14} /> : null}
                    </span>
                    <Avatar name={m.name} color={m.color} src={m.avatarUrl} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{m.name}</span>
                      {on && mode === "shares" ? (
                        <span className="text-xs text-ink-muted">
                          <Money value={share} className="font-sans" />
                        </span>
                      ) : null}
                    </span>
                  </button>

                  {!on ? (
                    <span className="text-[15px] text-ink-muted">ไม่ร่วม</span>
                  ) : mode === "equal" ? (
                    <Money value={share} className="text-[15px] font-semibold" />
                  ) : mode === "amount" ? (
                    <span className="flex h-11 w-[112px] items-center gap-1 rounded-[10px] border border-line-strong px-2.5 focus-within:border-primary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
                      <span aria-hidden="true" className="text-sm text-ink-muted">
                        ฿
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`ส่วนของ ${m.name} (บาท)`}
                        placeholder="0"
                        value={custom[m.id] ?? ""}
                        onChange={(e) => setCustom((prev) => ({ ...prev, [m.id]: formatBahtInput(e.target.value) }))}
                        className="w-full min-w-0 border-0 bg-transparent p-0 text-right font-display text-base font-semibold text-ink tabular-nums outline-none focus-visible:outline-none"
                      />
                    </span>
                  ) : (
                    <span className="flex items-center gap-0.5">
                      <button
                        type="button"
                        aria-label={`ลดส่วนของ ${m.name}`}
                        disabled={(weights[m.id] ?? 1) <= 1}
                        onClick={() => setWeights((w) => ({ ...w, [m.id]: Math.max(1, (w[m.id] ?? 1) - 1) }))}
                        className="flex size-11 cursor-pointer items-center justify-center rounded-[10px] border border-line-strong bg-surface text-ink hover:bg-bg disabled:cursor-not-allowed disabled:text-disabled disabled:hover:bg-surface"
                      >
                        <Icon name="minus" size={18} />
                      </button>
                      <span aria-live="polite" aria-label={`${weights[m.id] ?? 1} ส่วน`} className="w-7 text-center font-display text-[15px] font-semibold tabular-nums">
                        {weights[m.id] ?? 1}
                      </span>
                      <button
                        type="button"
                        aria-label={`เพิ่มส่วนของ ${m.name}`}
                        disabled={(weights[m.id] ?? 1) >= 99}
                        onClick={() => setWeights((w) => ({ ...w, [m.id]: Math.min(99, (w[m.id] ?? 1) + 1) }))}
                        className="flex size-11 cursor-pointer items-center justify-center rounded-[10px] border border-line-strong bg-surface text-ink hover:bg-bg disabled:cursor-not-allowed disabled:text-disabled"
                      >
                        <Icon name="plus" size={18} />
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          <div aria-live="polite">
            {status ? (
              <div className={cn("flex min-h-11 items-center justify-between gap-2 rounded-chip px-3 py-1.5 text-[13px] font-semibold", status.tone)}>
                <span>{status.text}</span>
                {status.spread ? (
                  <button
                    type="button"
                    onClick={spread}
                    className="relative min-h-8 shrink-0 cursor-pointer rounded-lg border border-current bg-surface px-2.5 text-xs font-semibold text-inherit before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] hover:bg-todo-soft"
                  >
                    เกลี่ยให้คนที่เหลือ
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-note`} className={fieldLabelClass}>
            โน้ต (ไม่บังคับ)
          </label>
          <textarea
            id={`${ids}-note`}
            rows={3}
            maxLength={MAX_NOTE}
            placeholder="เช่น ซื้อฝากที่บ้าน"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={textareaClass}
          />
        </div>

        {withPhotos ? <NewPhotoPicker files={photos} onChange={setPhotos} disabled={pending} hint="เพิ่มรูปของที่ซื้อหรือบรรยากาศไว้เป็นความจำ รูปจะอัปโหลดตอนกดบันทึก" /> : null}
      </div>

      <footer className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-line bg-surface px-5 pt-3 pb-[calc(28px+env(safe-area-inset-bottom))]">
        {error ? (
          <p role="alert" className="m-0 rounded-chip bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger-ink">
            {error}
          </p>
        ) : null}
        <Button type="submit" size="lg" block disabled={!canSave} aria-busy={pending || undefined} className="h-[54px]">
          {pending ? (photoProgress ? `กำลังอัปโหลดรูป ${photoProgress}…` : "กำลังบันทึก…") : `บันทึก · ${saveLabel}`}
        </Button>
      </footer>
    </form>
  );
}

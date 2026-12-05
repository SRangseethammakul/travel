import type { z } from "zod";
import { assertOwnerOrCreator } from "../auth/ownership.js";
import { newId } from "../db/ids.js";
import { formatBaht } from "../domain/format.js";
import { outstandingOf, refusedRemovedMember, split, SplitError, type FigureExpense, type ShareInput } from "../domain/money/index.js";
import { HttpError } from "../errors.js";
import { addActivity } from "../models/activity.model.js";
import { deleteExpense, findExpense, findExpenses, insertExpense, updateExpense } from "../models/expense.model.js";
import { loadBalanceInputs } from "../models/balance.model.js";
import { findGroupFund } from "../models/group-fund.model.js";
import { listAllTripMembers, listTripMembers } from "../models/member.model.js";
import { unlinkExpenseFromPlaces } from "../models/place.model.js";
import { unlinkExpense } from "../models/plan.model.js";
import { documentsExist } from "../models/reference.model.js";
import type { ExpenseDoc, MemberDoc } from "../schemas/models.js";
import { removeFiles } from "../storage/files.js";
import type { ExpenseCreateBody, ExpenseUpdateBody } from "../schemas/money.js";

const bad = (code: string, message: string) => new HttpError(400, code, message);
const expenseNotFound = () => new HttpError(404, "expense_not_found", "ไม่พบรายการนี้ อาจถูกลบไปแล้ว");
const label = (e: Pick<ExpenseDoc, "title" | "amount">) => `"${e.title}" ${formatBaht(e.amount)}`;

/** `fromGroupFund` here is the resolved state (true = on the Group Fund, `payerId` already the Holder), not the raw request. */
type ExpenseFields = Omit<z.infer<typeof ExpenseCreateBody>, "shares"> & { shares: ShareInput[] };

/**
 * Checks the rules zod cannot (400): payer and sharers are active Members of the trip (or already
 * on the Expense being edited, so a soft-removed Member does not lock old Expenses), the card
 * digits / card name only for card (a Fund Expense's payer is the Holder, who may be `pending`, so
 * the payer is not checked there), the slip (any method) from this trip; then resolves every
 * Share so they sum exactly to the amount.
 */
async function resolveFields(tripId: string, f: ExpenseFields, alreadyOn: string[] = []) {
  const memberIds = new Set((await listTripMembers(tripId)).filter((m) => m.status === "active").map((m) => m._id));
  for (const id of alreadyOn) memberIds.add(id);
  if ((!f.fromGroupFund && !memberIds.has(f.payerId)) || f.shares.some((s) => !memberIds.has(s.memberId))) {
    throw bad("unknown_member", "คนจ่ายและคนที่ร่วมหารต้องเป็นสมาชิกของทริปนี้");
  }
  if (f.cardLast4 && f.method !== "card") throw bad("invalid_card", "ใส่เลขท้ายบัตรได้เฉพาะการจ่ายด้วยบัตร");
  if (f.cardName && f.method !== "card") throw bad("invalid_card", "ใส่ชื่อบัตรได้เฉพาะการจ่ายด้วยบัตร");
  if (f.slipDocId && !(await documentsExist(tripId, [f.slipDocId]))) throw bad("unknown_document", "ไม่พบสลิปในทริปนี้");
  try {
    return split({ mode: f.splitMode, total: f.amount, payerId: f.payerId, shares: f.shares });
  } catch (err) {
    if (err instanceof SplitError) throw bad("invalid_split", "ยอดที่แบ่งต้องรวมเท่ากับยอดค่าใช้จ่ายพอดี");
    throw err;
  }
}

/** Stored fields from validated input; optional fields are left out when absent. */
function toDoc(f: ExpenseFields, shares: ExpenseDoc["shares"]) {
  return {
    title: f.title,
    category: f.category,
    payerId: f.payerId,
    ...(f.fromGroupFund ? { fromGroupFund: true as const } : {}),
    method: f.method,
    ...(f.cardLast4 ? { cardLast4: f.cardLast4 } : {}),
    ...(f.cardName ? { cardName: f.cardName } : {}),
    amount: f.amount,
    currency: "THB" as const,
    baseAmount: f.amount, // THB only for now
    splitMode: f.splitMode,
    shares,
    ...(f.slipDocId ? { slipDocId: f.slipDocId } : {}),
    ...(f.note?.trim() ? { note: f.note } : {}), // blank = no note
    date: f.date,
  };
}

const OPTIONAL_FIELDS = ["cardLast4", "cardName", "slipDocId", "note", "fromGroupFund"] as const;

/** Putting an Expense on the Group Fund needs an open one. Returns the Holder, who becomes `payerId`. */
async function openGroupFundHolder(tripId: string): Promise<string> {
  const groupFund = await findGroupFund(tripId);
  if (!groupFund) throw bad("group_fund_not_found", "ยังไม่มีกองกลางในทริปนี้");
  if (groupFund.status === "closed") throw new HttpError(409, "group_fund_closed", "ปิดกองกลางไปแล้ว จ่ายจากกองกลางไม่ได้");
  return groupFund.holderId;
}

const FUND_NOTE = " จากกองกลาง";

async function existingExpense(tripId: string, expenseId: string): Promise<ExpenseDoc> {
  const expense = await findExpense(tripId, expenseId);
  if (!expense) throw expenseNotFound();
  return expense;
}

/**
 * APP-29 — an old Expense may not change the figures of a removed Member (409). `next` null = delete.
 * Their current Outstanding is read as if the Group Fund were closed, so a Fund position counts too.
 */
async function assertRemovedMembersUnchanged(tripId: string, old: ExpenseDoc, next: FigureExpense | null): Promise<void> {
  const removed = (await listAllTripMembers(tripId)).filter((m) => m.status === "removed");
  if (removed.length === 0) return;
  const inputs = await loadBalanceInputs(tripId);
  const asClosed = { ...inputs, groupFund: inputs.groupFund ? { ...inputs.groupFund, status: "closed" as const } : null };
  const refusal = refusedRemovedMember(old, next, removed.map((m) => m._id), (id) => outstandingOf(asClosed, id));
  if (!refusal) return;
  const name = removed.find((m) => m._id === refusal.memberId)?.displayName ?? "";
  throw new HttpError(
    409,
    "member_removed",
    next
      ? `${name} ออกจากทริปแล้ว จึงแก้ยอดของเขาในรายการนี้ไม่ได้ (แก้ชื่อรายการ โน้ต และรูปได้)`
      : `${name} ออกจากทริปแล้ว จึงลบรายการที่มียอดของเขาไม่ได้`,
  );
}

/** A11 — every role sees all Expenses of the trip. */
export function list(tripId: string): Promise<ExpenseDoc[]> {
  return findExpenses(tripId);
}

/** A12 */
export function get(tripId: string, expenseId: string): Promise<ExpenseDoc> {
  return existingExpense(tripId, expenseId);
}

/** B29 — editor+. */
export async function create(me: MemberDoc, body: z.infer<typeof ExpenseCreateBody>): Promise<ExpenseDoc> {
  const onGroupFund = body.fromGroupFund === true;
  const fields: ExpenseFields = { ...body, payerId: onGroupFund ? await openGroupFundHolder(me.tripId) : body.payerId, fromGroupFund: onGroupFund };
  const shares = await resolveFields(me.tripId, fields);
  const expense: ExpenseDoc = { _id: newId(), tripId: me.tripId, ...toDoc(fields, shares), createdBy: me._id, createdAt: new Date() };
  await insertExpense(expense);
  await addActivity({ tripId: me.tripId, actorId: me._id, type: "expense", refId: expense._id, text: `เพิ่มค่าใช้จ่าย ${label(expense)}${onGroupFund ? FUND_NOTE : ""}` });
  return expense;
}

/**
 * B30 — owner, or the editor who created it. Shares are re-resolved from the merged fields.
 * `parseBody` runs after the 404/403 checks, so those answer before a bad body.
 */
export async function patch(me: MemberDoc, expenseId: string, parseBody: () => z.infer<typeof ExpenseUpdateBody>): Promise<ExpenseDoc> {
  const existing = await existingExpense(me.tripId, expenseId);
  assertOwnerOrCreator(me, existing.createdBy, "คุณแก้หรือลบได้เฉพาะรายการที่ตัวเองเพิ่ม");
  const body = parseBody();

  // docs/db/schema.md §5.7: moving onto the Group Fund needs it open; staying on it is allowed even when closed
  // (payerId follows the Holder); `false` moves it back and needs the real payer.
  const wasOnGroupFund = existing.fromGroupFund === true;
  let fromGroupFund = wasOnGroupFund;
  let payerId = body.payerId ?? existing.payerId;
  if (wasOnGroupFund && body.fromGroupFund === false) {
    if (body.payerId === undefined) throw bad("payer_required", "ต้องเลือกคนจ่ายเมื่อเปลี่ยนจากกองกลางเป็นสมาชิกจ่าย");
    fromGroupFund = false;
  } else if (!wasOnGroupFund && body.fromGroupFund === true) {
    payerId = await openGroupFundHolder(me.tripId);
    fromGroupFund = true;
  } else if (wasOnGroupFund) {
    payerId = (await findGroupFund(me.tripId))?.holderId ?? existing.payerId;
  }
  const method = body.method ?? existing.method;
  const fields: ExpenseFields = {
    title: body.title ?? existing.title,
    category: body.category ?? existing.category,
    payerId,
    fromGroupFund,
    method,
    // Changing the method away from card drops the card digits; the slip is kept for any method.
    cardLast4: body.cardLast4 === undefined ? (method === "card" ? existing.cardLast4 : undefined) : (body.cardLast4 ?? undefined),
    cardName: body.cardName === undefined ? (method === "card" ? existing.cardName : undefined) : (body.cardName ?? undefined),
    amount: body.amount ?? existing.amount,
    splitMode: body.splitMode ?? existing.splitMode,
    shares: body.shares ?? existing.shares,
    slipDocId: body.slipDocId === undefined ? existing.slipDocId : (body.slipDocId ?? undefined),
    note: body.note === undefined ? existing.note : (body.note ?? undefined),
    date: body.date ?? existing.date,
  };
  // A Member who is already on the Expense stays valid even if soft-removed; the old Holder is not a payer any more once it leaves the Group Fund.
  const shares = await resolveFields(me.tripId, fields, [...(wasOnGroupFund && !fromGroupFund ? [] : [existing.payerId]), ...existing.shares.map((s) => s.memberId)]);
  await assertRemovedMembersUnchanged(me.tripId, existing, { payerId, amount: fields.amount, fromGroupFund, shares });
  // $set / $unset never touch `photos`; an upload or delete between the read above and this write survives.
  const set = { ...toDoc(fields, shares), updatedBy: me._id, updatedAt: new Date() };
  const expense = await updateExpense(me.tripId, existing._id, set, OPTIONAL_FIELDS.filter((k) => !(k in set)));
  if (!expense) throw expenseNotFound();
  await addActivity({ tripId: me.tripId, actorId: me._id, type: "expense", refId: expense._id, text: `แก้ไขค่าใช้จ่าย ${label(expense)}${expense.fromGroupFund ? FUND_NOTE : ""}` });
  return expense;
}

/** B31 — owner, or the editor who created it. Transit cards and stay Places linking it lose the link. */
export async function remove(me: MemberDoc, expenseId: string): Promise<void> {
  const existing = await existingExpense(me.tripId, expenseId);
  assertOwnerOrCreator(me, existing.createdBy, "คุณแก้หรือลบได้เฉพาะรายการที่ตัวเองเพิ่ม");
  await assertRemovedMembersUnchanged(me.tripId, existing, null);
  const deleted = await deleteExpense(me.tripId, existing._id);
  if (!deleted) throw expenseNotFound();
  await removeFiles((deleted.photos ?? []).map((p) => p.fileKey)); // the photos of the document actually deleted
  await unlinkExpense(me.tripId, existing._id);
  await unlinkExpenseFromPlaces(me.tripId, existing._id);
  await addActivity({ tripId: me.tripId, actorId: me._id, type: "expense", refId: null, text: `ลบค่าใช้จ่าย ${label(existing)}${existing.fromGroupFund ? FUND_NOTE : ""}` });
}

"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "./expense-actions";
import { actionError, apiFetch, tripPath } from "./http";
import { isStaleGroupFundError } from "@/lib/group-fund";
import type { Satang } from "@/lib/money/format";
import type { GroupFund, ID } from "./types";

/**
 * Group Fund writes (B48–B54). The Server Action only checks the shape of the input for fast feedback;
 * the backend decides who may do what and whether the money rules allow it, and its Thai `message` is shown.
 * When the refusal means the page is out of date (closed meanwhile, deleted, already used), the page is
 * re-rendered under that message.
 */
const groupFundPath = (tripId: ID) => `${tripPath(tripId)}/group-fund`;

const MAX_NOTE = 200;

/**
 * A refusal is returned to the dialog that called, which shows it (inline while it is still there, as a toast if the
 * re-render removed it: see `useFundAction`). No flash cookie is left here, so nothing shows up on a later page.
 * A refusal that means the page is out of date also re-renders it.
 */
async function write(fn: () => Promise<unknown>): Promise<ActionResult> {
  try {
    await fn();
  } catch (e) {
    const { error, code } = actionError(e);
    if (isStaleGroupFundError(code)) revalidatePath("/", "layout");
    return { error, code };
  }
  // Expenses, Summary, Trips cards and Activity all depend on the Group Fund.
  revalidatePath("/", "layout");
  return null;
}

const isPositive = (n: unknown): n is Satang => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/** B48 — owner or editor sets it up. `targetPerMember` is optional; absent = no target. */
export async function createGroupFund(tripId: ID, holderId: ID, targetPerMember: Satang | null): Promise<ActionResult> {
  if (!holderId) return { error: "เลือกคนถือกอง" };
  if (targetPerMember !== null && !isPositive(targetPerMember)) return { error: "ใส่ยอดที่เก็บคนละมากกว่า 0 หรือเว้นว่างไว้" };
  return write(() =>
    apiFetch<GroupFund>(groupFundPath(tripId), {
      method: "POST",
      json: { holderId, ...(targetPerMember === null ? {} : { targetPerMember }) },
    }),
  );
}

/** B49 — manager. `targetPerMember: null` removes the target; the Holder only while the Group Fund is unused. */
export async function updateGroupFund(tripId: ID, patch: { holderId?: ID; targetPerMember?: Satang | null }): Promise<ActionResult> {
  if (patch.targetPerMember !== undefined && patch.targetPerMember !== null && !isPositive(patch.targetPerMember)) {
    return { error: "ใส่ยอดที่เก็บคนละมากกว่า 0 หรือเว้นว่างไว้" };
  }
  return write(() => apiFetch<GroupFund>(groupFundPath(tripId), { method: "PATCH", json: patch }));
}

/** B50 — manager, only while there is no contribution and no Fund Expense. */
export async function deleteGroupFund(tripId: ID): Promise<ActionResult> {
  return write(() => apiFetch<void>(groupFundPath(tripId), { method: "DELETE" }));
}

/** B51 — manager records money a Member put in, in one step. */
export async function addContribution(tripId: ID, input: { memberId: ID; amount: Satang; note?: string }): Promise<ActionResult> {
  if (!input.memberId) return { error: "เลือกคนที่ลงเงิน" };
  if (!isPositive(input.amount)) return { error: "ใส่จำนวนเงินมากกว่า 0" };
  const note = input.note?.trim();
  if (note && note.length > MAX_NOTE) return { error: `โน้ตยาวได้ไม่เกิน ${MAX_NOTE} ตัวอักษร` };
  return write(() =>
    apiFetch<GroupFund>(`${groupFundPath(tripId)}/contributions`, {
      method: "POST",
      json: { memberId: input.memberId, amount: input.amount, ...(note ? { note } : {}) },
    }),
  );
}

/** B52 — manager, while the Group Fund is open. */
export async function removeContribution(tripId: ID, contributionId: ID): Promise<ActionResult> {
  return write(() => apiFetch<GroupFund>(`${groupFundPath(tripId)}/contributions/${encodeURIComponent(contributionId)}`, { method: "DELETE" }));
}

/** B53 — manager. What is left (or missing) joins Outstanding. */
export async function closeGroupFund(tripId: ID): Promise<ActionResult> {
  return write(() => apiFetch<GroupFund>(`${groupFundPath(tripId)}/close`, { method: "POST" }));
}

/** B54 — manager, only while no Settlement has been created since it closed. */
export async function reopenGroupFund(tripId: ID): Promise<ActionResult> {
  return write(() => apiFetch<GroupFund>(`${groupFundPath(tripId)}/reopen`, { method: "POST" }));
}

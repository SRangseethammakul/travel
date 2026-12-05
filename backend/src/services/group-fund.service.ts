/**
 * Group Fund (docs/group-fund.md, docs/db/schema.md §5.7). Every write after create is: find the Group Fund (404),
 * manager check (403), then ONE conditional update; when nothing matched, re-read once and say why.
 */
import type { z } from "zod";
import { isDuplicateKeyError, newId } from "../db/ids.js";
import { formatBaht } from "../domain/format.js";
import { groupFundFigures } from "../domain/money/group-fund.js";
import { HttpError } from "../errors.js";
import { addActivity } from "../models/activity.model.js";
import { findExpenses } from "../models/expense.model.js";
import {
  NO_CONTRIBUTIONS,
  deleteUnusedGroupFund,
  findGroupFund,
  findGroupFundById,
  insertGroupFund,
  groupFundExpenseExists,
  pullContribution,
  pushContribution,
  settlementCreatedSince,
  updateGroupFund,
} from "../models/group-fund.model.js";
import { findActiveTripMember, findMemberAnyStatus, listAllTripMembers } from "../models/member.model.js";
import type { ContributionBody, GroupFundCreateBody, GroupFundUpdateBody } from "../schemas/group-fund.inputs.js";
import type { GroupFundDoc, MemberDoc } from "../schemas/models.js";
import type { GroupFundData } from "../views/group-fund.view.js";

const notFound = () => new HttpError(404, "group_fund_not_found", "ยังไม่มีกองกลางในทริปนี้");
const unknownMember = () => new HttpError(400, "unknown_member", "ต้องเลือกสมาชิกของทริปนี้");
const inUse = () => new HttpError(409, "group_fund_in_use", "กองกลางมีรายการเงินลงกองหรือค่าใช้จ่ายแล้ว เปลี่ยนคนถือกองหรือลบไม่ได้");
const closedError = () => new HttpError(409, "group_fund_closed", "ปิดกองกลางไปแล้ว");

const activity = (me: MemberDoc, text: string) => addActivity({ tripId: me.tripId, actorId: me._id, type: "settlement", refId: null, text });

/** The Group Fund with its figures and `canReopen`: 4 indexed reads, computed on every request. */
async function dataOf(groupFund: GroupFundDoc): Promise<GroupFundData> {
  const [members, expenses] = await Promise.all([listAllTripMembers(groupFund.tripId), findExpenses(groupFund.tripId)]);
  const holder = members.find((m) => m._id === groupFund.holderId);
  const canReopen =
    groupFund.status === "closed" &&
    holder !== undefined &&
    holder.status !== "removed" &&
    groupFund.closedAt !== undefined &&
    !(await settlementCreatedSince(groupFund.tripId, groupFund.closedAt));
  return { groupFund, figures: groupFundFigures(groupFund, expenses), members, canReopen };
}

/** Steps 1 and 2: the Group Fund must exist (404) and the Current Member must be its Holder or an owner (403). */
async function loadForManager(me: MemberDoc): Promise<GroupFundDoc> {
  const groupFund = await findGroupFund(me.tripId);
  if (!groupFund) throw notFound();
  if (me._id !== groupFund.holderId && me.role !== "owner") {
    throw new HttpError(403, "forbidden", "เฉพาะคนถือกองหรือผู้จัดทริปเท่านั้นที่จัดการกองกลางได้");
  }
  return groupFund;
}

/** Step 4: nothing matched. The Group Fund is gone (404), or the caller picks the error from what is there now. */
async function reread(groupFund: GroupFundDoc): Promise<GroupFundDoc> {
  const now = await findGroupFundById(groupFund.tripId, groupFund._id);
  if (!now) throw notFound();
  return now;
}

/** A18 */
export async function get(tripId: string): Promise<GroupFundData | null> {
  const groupFund = await findGroupFund(tripId);
  return groupFund ? dataOf(groupFund) : null;
}

/** B48 — owner, editor (checked by the route). */
export async function create(me: MemberDoc, input: z.infer<typeof GroupFundCreateBody>): Promise<GroupFundData> {
  const holder = await findActiveTripMember(me.tripId, input.holderId);
  if (!holder) throw unknownMember();
  const groupFund: GroupFundDoc = {
    _id: newId(),
    tripId: me.tripId,
    holderId: holder._id,
    ...(input.targetPerMember === undefined ? {} : { targetPerMember: input.targetPerMember }),
    status: "open",
    contributions: [],
    createdBy: me._id,
    createdAt: new Date(),
  };
  try {
    await insertGroupFund(groupFund);
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new HttpError(409, "group_fund_exists", "ทริปนี้มีกองกลางอยู่แล้ว");
    throw err;
  }
  await activity(me, `ตั้งกองกลาง ให้ ${holder.displayName} ถือกอง`);
  return dataOf(groupFund);
}

/** B49 — manager. Changing the Holder only while the Group Fund has no contributions and no Fund Expenses. */
export async function update(me: MemberDoc, parseBody: () => z.infer<typeof GroupFundUpdateBody>): Promise<GroupFundData> {
  const groupFund = await loadForManager(me);
  const body = parseBody();
  const changesHolder = body.holderId !== undefined && body.holderId !== groupFund.holderId;
  let holderName: string | undefined;
  if (changesHolder) {
    const holder = await findActiveTripMember(me.tripId, body.holderId!);
    if (!holder) throw unknownMember();
    holderName = holder.displayName;
    if (await groupFundExpenseExists(me.tripId)) throw inUse();
  }
  const set: Partial<GroupFundDoc> = {};
  if (changesHolder) set.holderId = body.holderId!;
  if (typeof body.targetPerMember === "number") set.targetPerMember = body.targetPerMember;
  const update = {
    ...(Object.keys(set).length > 0 ? { $set: set } : {}),
    ...(body.targetPerMember === null ? { $unset: { targetPerMember: "" as const } } : {}),
  };
  if (Object.keys(update).length === 0) return dataOf(groupFund);
  const updated = await updateGroupFund(groupFund, changesHolder ? { holderId: groupFund.holderId, ...NO_CONTRIBUTIONS } : {}, update);
  if (!updated) {
    await reread(groupFund);
    throw inUse();
  }
  const parts = [
    ...(holderName ? [`เปลี่ยนคนถือกองเป็น ${holderName}`] : []),
    ...(body.targetPerMember === undefined ? [] : [body.targetPerMember === null ? "ยกเลิกยอดเก็บต่อคน" : `ตั้งยอดเก็บคนละ ${formatBaht(body.targetPerMember)}`]),
  ];
  await activity(me, `แก้ไขกองกลาง: ${parts.join(" · ")}`);
  return dataOf(updated);
}

/** B50 — manager. Only while there are no contributions and no Fund Expenses. */
export async function remove(me: MemberDoc): Promise<void> {
  const groupFund = await loadForManager(me);
  if (await groupFundExpenseExists(me.tripId)) throw inUse();
  if (!(await deleteUnusedGroupFund(groupFund))) {
    await reread(groupFund);
    throw inUse();
  }
  await activity(me, "ลบกองกลาง");
}

/** B51 — manager. A contribution is one `$push` filtered on `status: "open"`, so it cannot race with closing. */
export async function addContribution(me: MemberDoc, parseBody: () => z.infer<typeof ContributionBody>): Promise<GroupFundData> {
  const groupFund = await loadForManager(me);
  const body = parseBody();
  const member = await findActiveTripMember(me.tripId, body.memberId);
  if (!member) throw unknownMember();
  const updated = await pushContribution(groupFund, {
    _id: newId(),
    memberId: member._id,
    amount: body.amount,
    ...(body.note ? { note: body.note } : {}),
    recordedBy: me._id,
    createdAt: new Date(),
  });
  if (!updated) {
    const now = await reread(groupFund);
    if (now.status === "closed") throw closedError();
    throw new HttpError(409, "contribution_limit", "บันทึกเงินลงกองได้สูงสุด 500 รายการ");
  }
  await activity(me, `รับเงินเข้ากองกลางจาก ${member.displayName} ${formatBaht(body.amount)}`);
  return dataOf(updated);
}

/** B52 — manager, while open. A removed Member's contribution stays: their position must stay explainable. */
export async function removeContribution(me: MemberDoc, contributionId: string): Promise<GroupFundData> {
  const groupFund = await loadForManager(me);
  if (groupFund.status === "closed") throw closedError();
  const contribution = groupFund.contributions.find((c) => c._id === contributionId);
  if (!contribution) throw new HttpError(404, "contribution_not_found", "ไม่พบรายการเงินลงกองนี้");
  const member = await findMemberAnyStatus(me.tripId, contribution.memberId);
  if (member?.status === "removed") {
    throw new HttpError(409, "member_removed", "สมาชิกคนนี้ถูกนำออกจากทริปแล้ว ลบรายการเงินลงกองของเขาไม่ได้");
  }
  const updated = await pullContribution(groupFund, contributionId);
  if (!updated) {
    const now = await reread(groupFund);
    if (now.status === "closed") throw closedError();
    throw new HttpError(404, "contribution_not_found", "ไม่พบรายการเงินลงกองนี้");
  }
  await activity(me, `ลบรายการเงินลงกองของ ${member?.displayName ?? "สมาชิก"} ${formatBaht(contribution.amount)}`);
  return dataOf(updated);
}

/** B53 — manager. */
export async function close(me: MemberDoc): Promise<GroupFundData> {
  const groupFund = await loadForManager(me);
  const updated = await updateGroupFund(groupFund, { status: "open" }, { $set: { status: "closed", closedAt: new Date(), closedBy: me._id } });
  if (!updated) {
    await reread(groupFund);
    throw closedError();
  }
  await activity(me, "ปิดกองกลาง");
  return dataOf(updated);
}

/**
 * B54 — manager. Refused when the Holder has been removed (a pending Holder is fine) or when any
 * Settlement was created at or after `closedAt`: refunds already sent would be counted wrongly.
 */
export async function reopen(me: MemberDoc): Promise<GroupFundData> {
  const groupFund = await loadForManager(me);
  if (groupFund.status !== "closed" || !groupFund.closedAt) throw new HttpError(409, "group_fund_open", "กองกลางยังไม่ได้ปิด");
  const holder = await findMemberAnyStatus(me.tripId, groupFund.holderId);
  if (!holder || holder.status === "removed") {
    throw new HttpError(409, "group_fund_holder_removed", "คนถือกองถูกนำออกจากทริปแล้ว เปิดกองอีกครั้งไม่ได้");
  }
  if (await settlementCreatedSince(me.tripId, groupFund.closedAt)) {
    throw new HttpError(409, "settled_after_close", "มีการแจ้งโอนเงินหลังปิดกองแล้ว เปิดกองอีกครั้งไม่ได้");
  }
  const updated = await updateGroupFund(groupFund, { status: "closed" }, { $set: { status: "open" }, $unset: { closedAt: "", closedBy: "" } });
  if (!updated) {
    await reread(groupFund);
    throw new HttpError(409, "group_fund_open", "กองกลางยังไม่ได้ปิด");
  }
  await activity(me, "เปิดกองกลางอีกครั้ง");
  return dataOf(updated);
}

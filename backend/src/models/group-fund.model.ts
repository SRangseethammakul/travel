import type { Filter, UpdateFilter } from "mongodb";
import { collections } from "../db/collections.js";
import { MAX_GROUP_FUND_CONTRIBUTIONS, type GroupFundContributionDoc, type GroupFundDoc } from "../schemas/models.js";

/** A18 and the start of every write (`groupFunds_trip`). Null = no Group Fund. */
export function findGroupFund(tripId: string): Promise<GroupFundDoc | null> {
  return collections.groupFunds().findOne({ tripId });
}

/** Re-read after a conditional update matched nothing. */
export function findGroupFundById(tripId: string, groupFundId: string): Promise<GroupFundDoc | null> {
  return collections.groupFunds().findOne({ _id: groupFundId, tripId });
}

/** Throws E11000 on `groupFunds_trip` when the Trip already has a Group Fund. */
export async function insertGroupFund(doc: GroupFundDoc): Promise<void> {
  await collections.groupFunds().insertOne(doc);
}

/**
 * One conditional write: the filter always starts with the Group Fund's `_id` and `tripId`, plus `extra`
 * (the status or "no contributions" the write depends on). Null = nothing matched.
 */
export function updateGroupFund(groupFund: GroupFundDoc, extra: Filter<GroupFundDoc>, update: UpdateFilter<GroupFundDoc>): Promise<GroupFundDoc | null> {
  return collections.groupFunds().findOneAndUpdate({ _id: groupFund._id, tripId: groupFund.tripId, ...extra }, update, { returnDocument: "after" });
}

/** Delete only while there are no contributions. Null = nothing matched. */
export function deleteUnusedGroupFund(groupFund: GroupFundDoc): Promise<GroupFundDoc | null> {
  return collections.groupFunds().findOneAndDelete({ _id: groupFund._id, tripId: groupFund.tripId, "contributions.0": { $exists: false } });
}

/** Filter pieces shared by the services. */
export const NO_CONTRIBUTIONS = { "contributions.0": { $exists: false } } as const;
export const HAS_ROOM = { [`contributions.${MAX_GROUP_FUND_CONTRIBUTIONS - 1}`]: { $exists: false } } as const;

export const pushContribution = (groupFund: GroupFundDoc, c: GroupFundContributionDoc) =>
  updateGroupFund(groupFund, { status: "open", ...HAS_ROOM }, { $push: { contributions: c } });

export const pullContribution = (groupFund: GroupFundDoc, contributionId: string) =>
  updateGroupFund(groupFund, { status: "open", "contributions._id": contributionId }, { $pull: { contributions: { _id: contributionId } } });

/** True when any Expense of the Trip is paid from the Group Fund (`expenses_trip_date` prefix). */
export async function groupFundExpenseExists(tripId: string): Promise<boolean> {
  return (await collections.expenses().findOne({ tripId, fromGroupFund: true }, { projection: { _id: 1 } })) !== null;
}

/** True when any Settlement of the Trip was created at or after `since`, whatever its status. */
export async function settlementCreatedSince(tripId: string, since: Date): Promise<boolean> {
  return (await collections.settlements().findOne({ tripId, createdAt: { $gte: since } }, { projection: { _id: 1 } })) !== null;
}

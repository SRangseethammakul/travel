import { collections } from "../db/collections.js";

/**
 * Everything needed to compute Net Balance / Outstanding for one trip (docs/db/schema.md §6):
 * all Members (incl. pending/removed, since old Expenses may name them), expenses (projected),
 * settlements, the Group Fund (null = none). Four reads, each on an index that starts with `tripId`.
 */
export async function loadBalanceInputs(tripId: string) {
  const [members, expenses, settlements, groupFund] = await Promise.all([
    collections.members().find({ tripId }, { projection: { _id: 1 } }).toArray(),
    collections.expenses().find({ tripId }, { projection: { payerId: 1, amount: 1, shares: 1, fromGroupFund: 1 } }).toArray(),
    collections.settlements().find({ tripId }, { projection: { fromId: 1, toId: 1, amount: 1, status: 1 } }).toArray(),
    collections.groupFunds().findOne({ tripId }, { projection: { holderId: 1, status: 1, "contributions.memberId": 1, "contributions.amount": 1 } }),
  ]);
  return { memberIds: members.map((m) => m._id), expenses, settlements, groupFund };
}

/** True if any Expense, Settlement or the Group Fund (as Holder or contributor, open or closed) of the trip names this Member. */
export async function isMemberReferenced(tripId: string, memberId: string): Promise<boolean> {
  const [expense, settlement, groupFund] = await Promise.all([
    collections.expenses().findOne({ tripId, $or: [{ payerId: memberId }, { "shares.memberId": memberId }] }, { projection: { _id: 1 } }),
    collections.settlements().findOne({ tripId, $or: [{ fromId: memberId }, { toId: memberId }] }, { projection: { _id: 1 } }),
    collections.groupFunds().findOne({ tripId, $or: [{ holderId: memberId }, { "contributions.memberId": memberId }] }, { projection: { _id: 1 } }),
  ]);
  return expense !== null || settlement !== null || groupFund !== null;
}

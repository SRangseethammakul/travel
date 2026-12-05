import type { GroupFundFigures, GroupFundRow } from "../domain/money/group-fund.js";
import type { GroupFundDoc, MemberDoc } from "../schemas/models.js";
import { serialize } from "./serialize.js";

/** What the service hands the view: the Group Fund, its computed figures, the Members, and whether it can be reopened. */
export interface GroupFundData {
  groupFund: GroupFundDoc;
  figures: GroupFundFigures;
  members: MemberDoc[];
  canReopen: boolean;
}

const noFigure = (memberId: string): GroupFundRow => ({ memberId, contributed: 0, share: 0, position: 0, settlementEffect: 0 });
const isZero = (r: GroupFundRow) => r.contributed === 0 && r.share === 0 && r.position === 0 && r.settlementEffect === 0;

/** Every active Member, plus anyone else with a figure other than 0. */
function rows(d: GroupFundData) {
  const byId = new Map(d.figures.rows.map((r) => [r.memberId, r]));
  const active = d.members.filter((m) => m.status === "active").map((m) => byId.get(m._id) ?? noFigure(m._id));
  const shown = new Set(active.map((r) => r.memberId));
  return [...active, ...d.figures.rows.filter((r) => !shown.has(r.memberId) && !isZero(r))];
}

/** A18 `GroupFundView`: the Group Fund with `id`, plus the computed figures. */
export function groupFundView(d: GroupFundData) {
  const { groupFund, figures } = d;
  return {
    ...serialize(groupFund),
    contributions: groupFund.contributions.map((c) => serialize(c)),
    contributed: figures.contributed,
    spent: figures.spent,
    balance: figures.balance,
    canReopen: d.canReopen,
    rows: rows(d),
  };
}

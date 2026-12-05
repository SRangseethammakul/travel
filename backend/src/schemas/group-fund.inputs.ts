/** Request schemas for the Group Fund (docs/group-fund.md B48–B51). */
import { z } from "zod";
import { Id, PositiveSatang } from "./common.js";

/** B48. `targetPerMember` is a positive amount or absent; `null` is not accepted here. */
export const GroupFundCreateBody = z.strictObject({
  holderId: Id,
  targetPerMember: PositiveSatang.optional(),
});

/** B49. `targetPerMember: null` removes the target. */
export const GroupFundUpdateBody = z.strictObject({
  holderId: Id.optional(),
  targetPerMember: PositiveSatang.nullable().optional(),
});

/** B51. A blank `note` counts as absent. */
export const ContributionBody = z.strictObject({
  memberId: Id,
  amount: PositiveSatang,
  note: z.string().trim().max(200).transform((v) => v || undefined).optional(),
});

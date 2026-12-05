import type { RequestHandler } from "express";
import { currentMember } from "../auth/middleware.js";
import { ContributionBody, GroupFundCreateBody, GroupFundUpdateBody } from "../schemas/group-fund.inputs.js";
import * as groupFund from "../services/group-fund.service.js";
import { groupFundView } from "../views/group-fund.view.js";
import { param } from "./params.js";

/** A18 — any role; `null` when the Trip has no Group Fund. */
export const getGroupFund: RequestHandler = async (req, res) => {
  const data = await groupFund.get(currentMember(req).tripId);
  res.json(data ? groupFundView(data) : null);
};

/** B48 — owner, editor. */
export const createGroupFund: RequestHandler = async (req, res) => {
  res.status(201).json(groupFundView(await groupFund.create(currentMember(req), GroupFundCreateBody.parse(req.body))));
};

/** B49 — manager (Holder or owner). `parseBody` runs after the 404/403 checks. */
export const updateGroupFund: RequestHandler = async (req, res) => {
  res.json(groupFundView(await groupFund.update(currentMember(req), () => GroupFundUpdateBody.parse(req.body))));
};

/** B50 — manager. */
export const deleteGroupFund: RequestHandler = async (req, res) => {
  await groupFund.remove(currentMember(req));
  res.status(204).end();
};

/** B51 — manager. */
export const addContribution: RequestHandler = async (req, res) => {
  res.status(201).json(groupFundView(await groupFund.addContribution(currentMember(req), () => ContributionBody.parse(req.body))));
};

/** B52 — manager. */
export const deleteContribution: RequestHandler = async (req, res) => {
  res.json(groupFundView(await groupFund.removeContribution(currentMember(req), param(req, "contributionId"))));
};

/** B53 — manager. */
export const closeGroupFund: RequestHandler = async (req, res) => {
  res.json(groupFundView(await groupFund.close(currentMember(req))));
};

/** B54 — manager. */
export const reopenGroupFund: RequestHandler = async (req, res) => {
  res.json(groupFundView(await groupFund.reopen(currentMember(req))));
};

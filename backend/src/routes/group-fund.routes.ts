import { Router } from "express";
import { requireRole } from "../auth/middleware.js";
import {
  addContribution,
  closeGroupFund,
  createGroupFund,
  deleteContribution,
  deleteGroupFund,
  getGroupFund,
  reopenGroupFund,
  updateGroupFund,
} from "../controllers/group-fund.controller.js";

/**
 * Mounted at /api/trips/:tripId/group-fund. Creating: owner or editor. Everything else after that: the Group Fund
 * Holder in any role, or an owner (the "manager" check is in the service).
 */
export const groupFundRoutes = Router();
groupFundRoutes.get("/", getGroupFund);
groupFundRoutes.post("/", requireRole("owner", "editor"), createGroupFund);
groupFundRoutes.patch("/", updateGroupFund);
groupFundRoutes.delete("/", deleteGroupFund);
groupFundRoutes.post("/contributions", addContribution);
groupFundRoutes.delete("/contributions/:contributionId", deleteContribution);
groupFundRoutes.post("/close", closeGroupFund);
groupFundRoutes.post("/reopen", reopenGroupFund);

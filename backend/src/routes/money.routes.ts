import { Router } from "express";
import { requireRole } from "../auth/middleware.js";
import { listActivity, markRead } from "../controllers/activity.controller.js";
import { getBalances, getSummary } from "../controllers/balance.controller.js";
import { createExpense, getExpense, listExpenses, patchExpense, removeExpense } from "../controllers/expense.controller.js";
import { removeExpensePhoto, uploadExpensePhoto } from "../controllers/expense-photo.controller.js";
import { confirmSettlement, listSettlements, replaceSlip, reportSettlement } from "../controllers/settlement.controller.js";

import { userLimiter } from "./rate-limit.js";
import { singleFile } from "./upload.js";

const editors = requireRole("owner", "editor");
/** Per User (not IP): this router is mounted behind `requireUser` in app.ts — keep it that way. */
const uploadLimiter = userLimiter();

/** Mounted at /api/trips/:tripId/expenses. Edit/delete: owner, or the editor who created it (checked in the controller). */
export const expenseRoutes = Router();
expenseRoutes.get("/", listExpenses);
expenseRoutes.post("/", editors, createExpense);
expenseRoutes.get("/:expenseId", getExpense);
expenseRoutes.patch("/:expenseId", editors, patchExpense);
expenseRoutes.delete("/:expenseId", editors, removeExpense);
// Photos: owner, or the editor who created the Expense (checked in the service).
expenseRoutes.post("/:expenseId/photos", editors, uploadLimiter, singleFile, uploadExpensePhoto);
expenseRoutes.delete("/:expenseId/photos/:photoId", editors, removeExpensePhoto);

/** Mounted at /api/trips/:tripId/settlements. Any role; sender/receiver checked in the conditional update. */
export const settlementRoutes = Router();
settlementRoutes.get("/", listSettlements);
settlementRoutes.post("/", reportSettlement);
settlementRoutes.post("/:settlementId/confirm", confirmSettlement);
settlementRoutes.post("/:settlementId/slip", replaceSlip);

/** Mounted at /api/trips/:tripId/balances and /summary. Any Member. */
export const balanceRoutes = Router();
balanceRoutes.get("/", getBalances);
export const summaryRoutes = Router();
summaryRoutes.get("/", getSummary);

/** Mounted at /api/trips/:tripId/activity. Any Member. */
export const activityRoutes = Router();
activityRoutes.get("/", listActivity);
activityRoutes.post("/read", markRead);

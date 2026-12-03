import { Router } from "express";
import {
  createPersonalExpense,
  getPersonalExpenses,
  removePersonalExpense,
  editPersonalExpense,
} from "../controllers/personal-expense.controller.js";
import { removePersonalExpensePhoto, uploadPersonalExpensePhoto } from "../controllers/expense-photo.controller.js";
import { userLimiter } from "./rate-limit.js";
import { singleFile } from "./upload.js";

/** Per User (not IP): mounted behind `requireUser` in app.ts — keep it that way. */
const uploadLimiter = userLimiter();

/**
 * Mounted at /api/trips/:tripId/personal-expenses behind requireUser + requireMember.
 * Any role; every query is scoped to the Current Member (`ownerId`).
 */
export const personalExpenseRoutes = Router();
personalExpenseRoutes.get("/", getPersonalExpenses);
personalExpenseRoutes.post("/", createPersonalExpense);
personalExpenseRoutes.patch("/:id", editPersonalExpense);
personalExpenseRoutes.delete("/:id", removePersonalExpense);
personalExpenseRoutes.post("/:id/photos", uploadLimiter, singleFile, uploadPersonalExpensePhoto);
personalExpenseRoutes.delete("/:id/photos/:photoId", removePersonalExpensePhoto);

import type { RequestHandler } from "express";
import { currentMember } from "../auth/middleware.js";
import { ExpenseCreateBody, ExpenseUpdateBody } from "../schemas/money.js";
import type { ExpenseDoc } from "../schemas/models.js";
import * as expenses from "../services/expense.service.js";
import { expenseView } from "../views/expense.view.js";
import { photoViewsOf } from "./expense-photo.controller.js";
import { param } from "./params.js";

/** The Expense as the API returns it, with signed photo URLs. */
async function withPhotos(expense: ExpenseDoc) {
  return expenseView(expense, (await photoViewsOf("expense", [expense])).get(expense._id));
}

/** A11 — every role sees all Expenses of the trip. */
export const listExpenses: RequestHandler = async (req, res) => {
  const list = await expenses.list(currentMember(req).tripId);
  const photos = await photoViewsOf("expense", list);
  res.json(list.map((e) => expenseView(e, photos.get(e._id))));
};

/** A12 */
export const getExpense: RequestHandler = async (req, res) => {
  res.json(await withPhotos(await expenses.get(currentMember(req).tripId, param(req, "expenseId"))));
};

/** B29 — editor+. */
export const createExpense: RequestHandler = async (req, res) => {
  const expense = await expenses.create(currentMember(req), ExpenseCreateBody.parse(req.body));
  res.status(201).json(await withPhotos(expense));
};

/** B30 — owner, or the editor who created it. */
export const patchExpense: RequestHandler = async (req, res) => {
  const expense = await expenses.patch(currentMember(req), param(req, "expenseId"), () => ExpenseUpdateBody.parse(req.body));
  res.json(await withPhotos(expense));
};

/** B31 — owner, or the editor who created it. */
export const removeExpense: RequestHandler = async (req, res) => {
  await expenses.remove(currentMember(req), param(req, "expenseId"));
  res.status(204).end();
};

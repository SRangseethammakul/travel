import { describe, expect, it } from "vitest";
import { countDue, dueDateYearError, dueLabel } from "./checklist";

const TODAY = "2026-12-03";

describe("dueLabel", () => {
  it("has no label without a date", () => {
    expect(dueLabel({ done: false }, TODAY)).toBeNull();
    expect(dueLabel({ done: true }, TODAY)).toBeNull();
  });
  it("tomorrow is upcoming", () => {
    expect(dueLabel({ done: false, dueDate: "2026-12-04" }, TODAY)).toEqual({
      state: "upcoming",
      label: "ภายใน 4 ธ.ค.",
    });
  });
  it("today is 'วันนี้'", () => {
    expect(dueLabel({ done: false, dueDate: TODAY }, TODAY)).toEqual({
      state: "today",
      label: "วันนี้",
    });
  });
  it("yesterday is overdue", () => {
    expect(dueLabel({ done: false, dueDate: "2026-12-02" }, TODAY)).toEqual({
      state: "overdue",
      label: "เลยกำหนด 2 ธ.ค.",
    });
  });
  it("done is never overdue or today", () => {
    expect(dueLabel({ done: true, dueDate: "2026-12-02" }, TODAY)?.state).toBe(
      "done",
    );
    expect(dueLabel({ done: true, dueDate: TODAY }, TODAY)).toEqual({
      state: "done",
      label: "ภายใน 3 ธ.ค.",
    });
  });
  it("adds the Buddhist year outside the current year", () => {
    expect(dueLabel({ done: false, dueDate: "2027-01-05" }, TODAY)?.label).toBe(
      "ภายใน 5 ม.ค. 2570",
    );
    expect(dueLabel({ done: false, dueDate: "2025-12-31" }, TODAY)?.label).toBe(
      "เลยกำหนด 31 ธ.ค. 2568",
    );
    expect(dueLabel({ done: true, dueDate: "2027-01-05" }, TODAY)?.label).toBe(
      "ภายใน 5 ม.ค. 2570",
    );
  });
});

describe("countDue", () => {
  const items = [
    { done: false, dueDate: "2026-12-01" },
    { done: true, dueDate: "2026-12-01" },
    { done: false, dueDate: TODAY },
    { done: false, dueDate: TODAY },
    { done: true, dueDate: TODAY },
    { done: false, dueDate: "2026-12-09" },
    { done: false },
  ];
  it("counts only unfinished items", () => {
    expect(countDue(items, TODAY)).toEqual({ overdue: 1, today: 2 });
  });
});

describe("dueDateYearError", () => {
  const MSG = "ใส่ปีเป็น ค.ศ. เช่น 2026 แทน 2569";
  it("accepts a normal date and 2399-12-31", () => {
    expect(dueDateYearError("2026-12-05")).toBeNull();
    expect(dueDateYearError("2399-12-31")).toBeNull();
  });
  it("rejects 2400-01-01 and a Buddhist year", () => {
    expect(dueDateYearError("2400-01-01")).toBe(MSG);
    expect(dueDateYearError("2569-12-05")).toBe(MSG);
  });
  it("rejects years with more than 4 digits", () => {
    expect(dueDateYearError("20260-12-05")).toBe(MSG);
    expect(dueDateYearError("+020260-12-05")).toBe(MSG);
  });
});

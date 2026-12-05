import { describe, expect, it } from "vitest";
import { splitModeHint } from "./labels";

describe("splitModeHint", () => {
  it("says the satang remainder goes to the Holder for a Fund Expense", () => {
    expect(splitModeHint("equal", true)).toBe("ทุกคนจ่ายเท่ากัน เศษสตางค์รวมไว้กับคนถือกอง");
  });
  it("keeps the payer wording for a normal Expense and for other modes", () => {
    expect(splitModeHint("equal", false)).toBe("ทุกคนจ่ายเท่ากัน เศษสตางค์รวมไว้กับผู้จ่าย");
    expect(splitModeHint("amount", true)).toContain("ใส่ยอดของแต่ละคนเอง");
  });
});

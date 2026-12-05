import { describe, expect, it } from "vitest";
import { isGroupFundActivity } from "./activity-view";

describe("isGroupFundActivity", () => {
  it("is true only for a settlement event with no refId", () => {
    expect(isGroupFundActivity({ type: "settlement", refId: null })).toBe(true);
    expect(isGroupFundActivity({ type: "settlement", refId: "s1" })).toBe(false);
    expect(isGroupFundActivity({ type: "expense", refId: null })).toBe(false);
    expect(isGroupFundActivity({ type: "plan", refId: null })).toBe(false);
  });
});

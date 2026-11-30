import { describe, expect, it } from "vitest";
import { slipLabel } from "./slip-label";

describe("slipLabel", () => {
  it("calls a PromptPay proof a slip", () => {
    expect(slipLabel("promptpay")).toBe("สลิป");
  });
  it("calls the proof for other methods a receipt", () => {
    for (const m of ["cash", "card", "wallet"] as const) expect(slipLabel(m)).toBe("ใบเสร็จ");
  });
});

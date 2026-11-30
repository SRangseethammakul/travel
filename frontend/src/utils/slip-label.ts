import type { PaymentMethod } from "@/lib/api/types";

/** A PromptPay transfer proof is a "สลิป"; for cash / card / wallet it is a receipt ("ใบเสร็จ"). */
export function slipLabel(method: PaymentMethod): string {
  return method === "promptpay" ? "สลิป" : "ใบเสร็จ";
}

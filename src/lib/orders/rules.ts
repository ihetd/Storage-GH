// The rules an order must pass before it can be confirmed or sent to the
// delivery company. Pure functions, shared by the server and the browser, so
// the form, the confirm step and the export can never disagree.

import { normalizeIraqiPhone, westernDigits } from "@/lib/shop-order";

export const ORDER_TYPES = ["DEFAULT", "EXCHANGE", "RETURN"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

/** The smallest amount a normal order can collect, in dinars. */
export const MIN_PRICE = 1000;

export type OrderProblem =
  | "price_missing"
  | "price_too_low"
  | "phone_invalid"
  | "province_missing"
  | "province_unknown"
  | "value_missing"
  | "address_missing"
  | "items_missing";

export const PROBLEM_TEXT: Record<OrderProblem, string> = {
  price_missing: "The price is missing.",
  price_too_low: `The price is under ${MIN_PRICE.toLocaleString("en-US")} IQD.`,
  phone_invalid: "The phone number is not a valid Iraqi mobile.",
  province_missing: "The province is missing.",
  province_unknown: "The delivery company has no province with this name.",
  value_missing: "It collects nothing, and its products have no price to declare as their value.",
  address_missing: "The address is missing.",
  items_missing: "No product and size were picked.",
};

/** "25,000", "٢٥٠٠٠", "25000 د.ع" -> 25000. Anything else -> null. */
export function parsePrice(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isInteger(input) && input >= 0 ? input : null;
  const digits = westernDigits(input)
    .replace(/د\.?\s?ع\.?|IQD/gi, "")
    .replace(/[,،٬\s]/g, "");
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
}

export type CheckableOrder = {
  type: string;
  total: number | null;
  phone: string;
  governorate: string;
  address: string;
  itemCount: number;
};

/**
 * Everything wrong with an order, most serious first. An empty list means it
 * is safe to confirm and to export.
 *
 * The delivery company collects whatever number is in the price column, so a
 * missing price is a free order. Zero is accepted only for an exchange or a
 * return, where collecting nothing can be right. Anything between 1 and 999
 * is never right: it is a price typed in thousands ("25" for 25,000).
 */
export function orderProblems(o: CheckableOrder): OrderProblem[] {
  const out: OrderProblem[] = [];
  if (o.total === null || !Number.isInteger(o.total) || o.total < 0) out.push("price_missing");
  else if (o.total < MIN_PRICE && (o.type === "DEFAULT" || o.total !== 0)) out.push("price_too_low");
  if (!normalizeIraqiPhone(o.phone)) out.push("phone_invalid");
  if (!o.governorate.trim()) out.push("province_missing");
  if (!o.address.trim()) out.push("address_missing");
  if (o.itemCount < 1) out.push("items_missing");
  return out;
}

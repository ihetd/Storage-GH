import { PROVINCES, parseOrderMessage } from "@/lib/order-parser";
import type { DraftInput } from "./service";

// Turns a message into a draft order. The parser reads; this file decides what
// the reading means for us. It never decides that an order is correct: that is
// the reviewer's job.

export { PROVINCES };

/** Read a message into the fields of a draft order. */
export function draftFromMessage(
  raw: string,
  source: "TELEGRAM" | "MANUAL",
  telegram?: { chatId: bigint; messageId: number; sender?: string | null; postedAt?: Date },
): DraftInput {
  const p = parseOrderMessage(raw);
  return {
    source,
    rawMessage: raw,
    phone: p.phone || null,
    phone2: p.phone2 || null,
    province: p.province || null,
    area: p.area || null,
    address: p.address || null,
    note: p.deliveryNote || null,
    productText: p.productText || null,
    price: p.price,
    type: p.type,
    issues: p.issues,
    telegram,
  };
}

/**
 * Is this message an order at all? A channel also carries ordinary chat. An
 * order always has a phone number or a price; anything with neither is left
 * alone, with no draft and no emoji.
 */
export function looksLikeOrder(d: DraftInput): boolean {
  return Boolean(d.phone) || d.price !== null;
}

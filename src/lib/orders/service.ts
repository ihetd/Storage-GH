import { prisma } from "@/lib/prisma";
import { normalizeIraqiPhone } from "@/lib/shop-order";
import { deliveryFormat } from "./export";
import { ORDER_TYPES, orderProblems, type OrderProblem, type OrderType } from "./rules";
import { BusyError, SoldOutError, mergeLines, orderTransaction, returnStock, takeStock } from "./stock";

// Everything that creates or changes an order goes through this file. Pages,
// server actions and the Telegram webhook are thin callers: they check who is
// asking, then call one of these. None of these functions checks permissions.

export type DraftInput = {
  source: "TELEGRAM" | "MANUAL";
  rawMessage: string;
  phone: string | null;
  phone2: string | null;
  province: string | null;
  area: string | null;
  address: string | null;
  note: string | null;
  productText: string | null;
  price: number | null;
  type: OrderType;
  issues: string[];
  telegram?: { chatId: bigint; messageId: number };
};

const clip = (s: string | null | undefined, max: number) => (s ?? "").trim().slice(0, max);

/** The parser writes phones as 9647…; orders keep them as 07…. Unknown stays as typed. */
function storedPhone(p: string | null): string {
  if (!p) return "";
  return normalizeIraqiPhone(p) ?? clip(p, 30);
}

function draftData(d: DraftInput) {
  return {
    type: d.type,
    phone: storedPhone(d.phone),
    phone2: d.phone2 ? storedPhone(d.phone2) : null,
    governorate: clip(d.province, 60),
    area: clip(d.area, 120) || null,
    address: clip(d.address, 300),
    note: clip(d.note, 300) || null,
    productText: clip(d.productText, 300) || null,
    // A draft with no readable price holds 0 and says so in `issues`; it
    // cannot be confirmed until a person types the price.
    subtotal: d.price ?? 0,
    deliveryFee: 0,
    total: d.price ?? 0,
    issues: d.issues,
    rawMessage: d.rawMessage.slice(0, 4000),
  };
}

/**
 * Save a message as a draft order. A Telegram message that was already saved
 * is returned as it is (created: false), so redelivery never duplicates it.
 */
export async function createDraft(d: DraftInput): Promise<{ id: string; number: number; created: boolean }> {
  if (d.telegram) {
    const key = { telegramChatId: d.telegram.chatId, telegramMessageId: d.telegram.messageId };
    // Insert-if-absent in one statement: the unique index on (chat, message)
    // decides the winner when Telegram delivers the same message twice at once.
    const inserted = await prisma.order.createMany({
      data: [{ ...draftData(d), ...key, status: "DRAFT", source: "TELEGRAM", customerName: "A" }],
      skipDuplicates: true,
    });
    const order = await prisma.order.findUniqueOrThrow({
      where: { telegramChatId_telegramMessageId: key },
      select: { id: true, number: true },
    });
    return { ...order, created: inserted.count === 1 };
  }
  const order = await prisma.order.create({
    data: { ...draftData(d), status: "DRAFT", source: d.source, customerName: "A" },
    select: { id: true, number: true },
  });
  return { ...order, created: true };
}

/** A Telegram message was edited: refresh its draft, unless a person already acted on it. */
export async function refreshDraftFromEdit(d: DraftInput): Promise<boolean> {
  if (!d.telegram) return false;
  const res = await prisma.order.updateMany({
    where: { telegramChatId: d.telegram.chatId, telegramMessageId: d.telegram.messageId, status: "DRAFT" },
    data: draftData(d),
  });
  return res.count === 1;
}

export type ConfirmInput = {
  phone: string;
  phone2?: string | null;
  governorate: string;
  area?: string | null;
  address: string;
  note?: string | null;
  type: string;
  /** What the delivery company collects, in dinars. */
  price: number | null;
  items: { variantId: string; qty: number }[];
};

export type TelegramRef = { chatId: bigint; messageId: number } | null;

export type ConfirmResult =
  | { ok: true; number: number; telegram: TelegramRef }
  | { ok: false; error: string; problems?: OrderProblem[] };

/**
 * Turn a draft into a confirmed order: check it, attach the real products and
 * sizes, and take them from stock, all in one transaction.
 */
export async function confirmDraft(orderId: string, input: ConfirmInput, userId: string): Promise<ConfirmResult> {
  const type = (ORDER_TYPES as readonly string[]).includes(input.type) ? (input.type as OrderType) : "DEFAULT";
  const lines = mergeLines(
    input.items
      .filter((i) => i.variantId && Number.isInteger(i.qty) && i.qty > 0 && i.qty <= 50)
      .map((i) => ({ productVariantId: i.variantId, qty: i.qty })),
  );
  const phone = normalizeIraqiPhone(input.phone);
  // Many messages give only province and area. The area then serves as the
  // address, so the delivery file never has an empty address cell.
  const address = clip(input.address, 300) || clip(input.area, 300);
  const problems = orderProblems({
    type,
    total: input.price,
    phone: input.phone,
    governorate: input.governorate,
    address,
    itemCount: lines.length,
  });
  if (problems.length || !phone || input.price === null) {
    return { ok: false, error: "Fix the marked fields first.", problems };
  }
  const price = input.price;
  // Saved under the delivery company's own spelling, so the export can never
  // meet a province it does not know.
  const governorate = deliveryFormat(null).province(input.governorate);
  if (governorate === null) return { ok: false, error: "Pick the province from the list." };

  const variants = await prisma.productVariant.findMany({
    where: { id: { in: lines.map((l) => l.productVariantId) }, product: { scheduled: false } },
    select: {
      id: true,
      label: true,
      product: { select: { name: true, shopTitle: true, shopSubtitle: true, price: true } },
    },
  });
  if (variants.length !== lines.length) return { ok: false, error: "A picked product no longer exists. Pick again." };
  const byId = new Map(variants.map((v) => [v.id, v]));

  try {
    const done = await orderTransaction(async (tx) => {
      // Claim the draft first. Only one confirm can flip DRAFT to CONFIRMED,
      // so a double click or two staff at once cannot take stock twice.
      const claimed = await tx.order.updateMany({
        where: { id: orderId, status: "DRAFT", stockTaken: false },
        data: {
          status: "CONFIRMED",
          stockTaken: true,
          type,
          phone,
          phone2: input.phone2 ? (normalizeIraqiPhone(input.phone2) ?? null) : null,
          governorate,
          area: clip(input.area, 120) || null,
          address,
          note: clip(input.note, 300) || null,
          subtotal: price,
          deliveryFee: 0,
          total: price,
          issues: [],
          confirmedById: userId,
        },
      });
      if (claimed.count !== 1) return null;

      await tx.orderItem.deleteMany({ where: { orderId } });
      await tx.orderItem.createMany({
        data: lines.map((l) => {
          const v = byId.get(l.productVariantId)!;
          return {
            orderId,
            productVariantId: v.id,
            title: v.product.shopTitle || v.product.name,
            subtitle: v.product.shopSubtitle,
            size: v.label,
            price: v.product.price ?? 0,
            qty: l.qty,
          };
        }),
      });
      await takeStock(tx, orderId, lines);
      return tx.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { number: true, telegramChatId: true, telegramMessageId: true },
      });
    });
    if (!done) return { ok: false, error: "This order was already confirmed or cancelled." };
    return { ok: true, number: done.number, telegram: telegramRef(done) };
  } catch (e) {
    if (e instanceof SoldOutError) {
      const v = byId.get(e.variantId);
      const name = v ? `${v.product.shopTitle || v.product.name} (${v.label})` : "a size";
      return { ok: false, error: `Not enough stock for ${name}. Nothing was changed.` };
    }
    if (e instanceof BusyError) return { ok: false, error: "Someone else is changing this order or its stock. Nothing was changed; try again." };
    throw e;
  }
}

function telegramRef(o: { telegramChatId: bigint | null; telegramMessageId: number | null }): TelegramRef {
  return o.telegramChatId !== null && o.telegramMessageId !== null
    ? { chatId: o.telegramChatId, messageId: o.telegramMessageId }
    : null;
}

export const STAFF_STATUSES = ["NEW", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "RETURNED"] as const;
export type StaffStatus = (typeof STAFF_STATUSES)[number];
const CLOSED: readonly string[] = ["CANCELLED", "RETURNED"];

export type StatusResult = { ok: true; telegram: TelegramRef } | { ok: false; error: string };

/**
 * Move an order to another status. Cancelling or returning gives its stock
 * back, once. A draft can only be cancelled here; confirming has its own path.
 */
export async function changeStatus(orderId: string, next: StaffStatus): Promise<StatusResult> {
  try {
    return await runStatusChange(orderId, next);
  } catch (e) {
    if (e instanceof BusyError) return { ok: false, error: "Someone else is changing this order or its stock. Nothing was changed; try again." };
    throw e;
  }
}

function runStatusChange(orderId: string, next: StaffStatus): Promise<StatusResult> {
  return orderTransaction(async (tx): Promise<StatusResult> => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        stockTaken: true,
        stockReturned: true,
        telegramChatId: true,
        telegramMessageId: true,
        items: { select: { productVariantId: true, qty: true } },
      },
    });
    if (!order) return { ok: false, error: "Order not found." };
    const closing = CLOSED.includes(next);
    if (order.status === "DRAFT" && next !== "CANCELLED") {
      return { ok: false, error: "Check and confirm this order first." };
    }
    if (order.stockReturned && !closing) {
      return { ok: false, error: "This order was cancelled and its stock went back. Enter it again as a new order." };
    }

    const giveBack = closing && order.stockTaken && !order.stockReturned;
    // The flag is flipped by a conditional update, so two cancels at once
    // cannot both return the stock.
    const moved = await tx.order.updateMany({
      where: { id: orderId, status: order.status, stockReturned: order.stockReturned },
      data: { status: next, ...(giveBack ? { stockReturned: true } : {}) },
    });
    if (moved.count !== 1) return { ok: false, error: "The order changed while you were looking at it. Reload and try again." };
    if (giveBack) {
      await returnStock(
        tx,
        orderId,
        order.items.flatMap((i) => (i.productVariantId ? [{ productVariantId: i.productVariantId, qty: i.qty }] : [])),
      );
    }
    return { ok: true, telegram: telegramRef(order) };
  });
}

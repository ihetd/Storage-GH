import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeIraqiPhone } from "@/lib/shop-order";
import { deliveryFormat } from "./export";
import { ORDER_TYPES, orderProblems, type OrderProblem, type OrderType } from "./rules";
import { BusyError, SoldOutError, mergeLines, orderTransaction, returnStock, takeStock } from "./stock";
import { addCommission, removeCommission } from "./commission";
import { syncSale } from "./sales";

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
  /** postedAt: when an old message was first posted, so it lands on its own day. */
  telegram?: { chatId: bigint; messageId: number; sender?: string | null; postedAt?: Date };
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
    ...split(d.price ?? 0),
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
      data: [
        {
          ...draftData(d),
          ...key,
          sender: d.telegram.sender ?? null,
          ...(d.telegram.postedAt ? { createdAt: d.telegram.postedAt } : {}),
          status: "DRAFT",
          source: "TELEGRAM",
          customerName: "A",
        },
      ],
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
    // The message changed, so what the AI read from the old text is dropped.
    data: { ...draftData(d), aiPicks: Prisma.DbNull },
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

/** Delivery costs the shop the same for every order, wherever it goes. */
export const ORDER_DELIVERY_FEE = 5000;

/** The collected amount as products + delivery. A price below the fee is kept whole. */
function split(price: number): { subtotal: number; deliveryFee: number } {
  const deliveryFee = price >= ORDER_DELIVERY_FEE ? ORDER_DELIVERY_FEE : 0;
  return { subtotal: price - deliveryFee, deliveryFee };
}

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
    where: { id: { in: lines.map((l) => l.productVariantId) }, product: { scheduled: false, archived: false } },
    select: {
      id: true,
      label: true,
      product: { select: { name: true, shopTitle: true, shopSubtitle: true, price: true, costPrice: true } },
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
          ...split(price),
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
            cost: v.product.costPrice,
            qty: l.qty,
          };
        }),
      });
      await takeStock(tx, orderId, lines);
      await addCommission(tx, orderId, userId);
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
    // Lock the order before reading its items. An edit that is changing the
    // items right now finishes first, so the pieces given back are the ones
    // the order really holds, not the ones it held a moment ago.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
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
    // A cancelled or returned order no longer earns its commission.
    if (closing) await removeCommission(tx, orderId);
    // ...and no longer counts in Money, if it had been sent out.
    await syncSale(tx, orderId);
    return { ok: true, telegram: telegramRef(order) };
  });
}

// --- editing an order after it was confirmed --------------------------------

export type EditInput = ConfirmInput & { customerName?: string | null };
export type OrderChangeLine = { field: string; from: string; to: string };
export type EditResult =
  | { ok: true; changes: OrderChangeLine[]; wasExported: boolean }
  | { ok: false; error: string; problems?: OrderProblem[] };

/** The name stored when the customer's name is not known. */
const NO_NAME = "A";
const itemText = (i: { title: string; size: string; qty: number }) => `${i.title} (${i.size}) × ${i.qty}`;

/**
 * Change a confirmed order in place. It keeps its number. The same checks as
 * confirming run again, the stock follows the items (only the difference
 * moves), and every changed field is written down with its old and new value,
 * all in one transaction: either everything is saved or nothing is.
 */
export async function editOrder(orderId: string, input: EditInput, user: { id: string; name: string }): Promise<EditResult> {
  const type = (ORDER_TYPES as readonly string[]).includes(input.type) ? (input.type as OrderType) : "DEFAULT";
  const lines = mergeLines(
    input.items
      .filter((i) => i.variantId && Number.isInteger(i.qty) && i.qty > 0 && i.qty <= 50)
      .map((i) => ({ productVariantId: i.variantId, qty: i.qty })),
  );
  const phone = normalizeIraqiPhone(input.phone);
  const address = clip(input.address, 300) || clip(input.area, 300);
  const price = input.price;
  const governorate = deliveryFormat(null).province(input.governorate);

  const variants = await prisma.productVariant.findMany({
    where: { id: { in: lines.map((l) => l.productVariantId) } },
    select: { id: true, label: true, product: { select: { name: true, shopTitle: true, shopSubtitle: true, price: true, costPrice: true, scheduled: true, archived: true } } },
  });
  if (variants.length !== lines.length) return { ok: false, error: "A picked product no longer exists. Pick again." };
  const byId = new Map(variants.map((v) => [v.id, v]));

  try {
    return await orderTransaction(async (tx): Promise<EditResult> => {
      // Lock the order first, as confirming and cancelling do, so an edit and
      // a cancel of the same order wait for each other instead of crossing.
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: { orderBy: { title: "asc" } } } });
      if (!order) return { ok: false, error: "Order not found." };
      if (order.status === "DRAFT") return { ok: false, error: "Check and confirm this order first." };
      if (CLOSED.includes(order.status) || order.stockReturned || !order.stockTaken) {
        return { ok: false, error: "This order is closed and its stock went back. Enter it again as a new order." };
      }

      // Items whose product was deleted from stock stay as they are: there is
      // nothing on the shelf to move for them.
      const kept = order.items.filter((i) => !i.productVariantId);
      const linked = order.items.filter((i) => i.productVariantId);
      const problems = orderProblems({
        type,
        total: price,
        phone: input.phone,
        governorate: input.governorate,
        address,
        itemCount: lines.length + kept.length,
      });
      if (problems.length || !phone || price === null) return { ok: false, error: "Fix the marked fields first.", problems };
      if (governorate === null) return { ok: false, error: "Pick the province from the list." };

      const before = new Map(mergeLines(linked.map((i) => ({ productVariantId: i.productVariantId!, qty: i.qty }))).map((l) => [l.productVariantId, l.qty]));
      const after = new Map(lines.map((l) => [l.productVariantId, l.qty]));
      const itemsChanged = before.size !== after.size || [...after].some(([id, qty]) => before.get(id) !== qty);
      for (const l of lines) {
        const p = byId.get(l.productVariantId)!.product;
        if ((p.scheduled || p.archived) && !before.has(l.productVariantId)) {
          return { ok: false, error: "A picked product is not on sale yet. Pick again." };
        }
      }

      const newItems = lines.map((l) => {
        const v = byId.get(l.productVariantId)!;
        return {
          orderId,
          productVariantId: v.id,
          title: v.product.shopTitle || v.product.name,
          subtitle: v.product.shopSubtitle,
          size: v.label,
          price: v.product.price ?? 0,
          cost: v.product.costPrice,
          qty: l.qty,
        };
      });

      const name = clip(input.customerName, 80) || NO_NAME;
      const next = {
        customerName: name,
        phone,
        phone2: input.phone2 ? (normalizeIraqiPhone(input.phone2) ?? null) : null,
        governorate,
        area: clip(input.area, 120) || null,
        address,
        note: clip(input.note, 300) || null,
        type,
        total: price,
      };
      const shown = (v: string | number | null) => (v === null || v === NO_NAME ? "" : String(v));
      const LABEL: Record<keyof typeof next, string> = {
        customerName: "Name",
        phone: "Phone",
        phone2: "Second phone",
        governorate: "Province",
        area: "Area",
        address: "Address",
        note: "Note",
        type: "Type",
        total: "Price",
      };
      const changes: OrderChangeLine[] = [];
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        const from = shown(order[key]);
        const to = shown(next[key]);
        if (from !== to) changes.push({ field: LABEL[key], from, to });
      }
      if (itemsChanged) {
        changes.push({
          field: "Items",
          from: [...linked, ...kept].map(itemText).join(", "),
          to: [...newItems, ...kept].map(itemText).join(", "),
        });
      }
      if (changes.length === 0) return { ok: true, changes, wasExported: order.exportedAt !== null };

      const record = await tx.orderChange.create({
        data: { orderId, userId: user.id, userName: user.name, changes },
        select: { id: true },
      });
      // An order from the store keeps its delivery fee inside the total.
      const fee = split(price).deliveryFee;
      await tx.order.update({ where: { id: orderId }, data: { ...next, deliveryFee: fee, subtotal: price - fee, aiConfirmed: false } });

      if (itemsChanged) {
        await tx.orderItem.deleteMany({ where: { orderId, productVariantId: { not: null } } });
        await tx.orderItem.createMany({ data: newItems });
        // Only the difference moves, one size at a time in a fixed order (the
        // same order every other stock change uses, so they cannot deadlock).
        const ref = `order-edit:${record.id}`;
        for (const id of [...new Set([...before.keys(), ...after.keys()])].sort()) {
          const delta = (after.get(id) ?? 0) - (before.get(id) ?? 0);
          if (delta > 0) await takeStock(tx, orderId, [{ productVariantId: id, qty: delta }], ref);
          else if (delta < 0) await returnStock(tx, orderId, [{ productVariantId: id, qty: -delta }], ref);
        }
      }
      // Money last, after the stock: every flow touches them in that order.
      await syncSale(tx, orderId, user.id);
      return { ok: true, changes, wasExported: order.exportedAt !== null };
    });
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

// --- sending an order to the delivery company again ------------------------------

/**
 * Put an already exported order back into the next delivery file. Only a
 * person does this, never an edit by itself: the delivery company still holds
 * the earlier copy, and a second copy sent blindly would be shipped twice.
 */
export async function sendToDeliveryAgain(
  orderId: string,
  user: { id: string; name: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.order.updateMany({
      where: { id: orderId, status: "CONFIRMED", exportedAt: { not: null } },
      data: { exportedAt: null },
    });
    if (claimed.count !== 1) {
      return { ok: false as const, error: "Only a confirmed order that was already sent can be sent again." };
    }
    await tx.orderChange.create({
      data: {
        orderId,
        userId: user.id,
        userName: user.name,
        changes: [{ field: "Delivery file", from: "sent", to: "will be in the next file again" }],
      },
    });
    return { ok: true as const };
  });
}

// --- a Telegram message edited after its order was confirmed ----------------------

/** Field names used in the change history for Telegram edits. */
export const TELEGRAM_EDIT = "Telegram message";
export const TELEGRAM_EDIT_CHECKED = "Telegram edit checked";

const sameText = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * The channel message of an order a person already confirmed was edited.
 * The order is NOT changed (stock and the delivery file depend on it); the new
 * text is kept in the order's history so a person can compare and decide.
 * Returns the message to flag, or null when there is nothing new to say.
 */
export async function noteEditAfterConfirm(d: DraftInput): Promise<TelegramRef> {
  if (!d.telegram) return null;
  const order = await prisma.order.findUnique({
    where: { telegramChatId_telegramMessageId: { telegramChatId: d.telegram.chatId, telegramMessageId: d.telegram.messageId } },
    select: { id: true, status: true, rawMessage: true, changes: { orderBy: { createdAt: "desc" }, select: { changes: true } } },
  });
  if (!order || order.status === "DRAFT" || order.status === "CANCELLED" || order.status === "RETURNED") return null;

  const next = d.rawMessage.slice(0, 4000);
  let current = order.rawMessage ?? "";
  for (const c of order.changes) {
    const line = (c.changes as OrderChangeLine[]).find((l) => l.field === TELEGRAM_EDIT);
    if (line) {
      current = line.to;
      break;
    }
  }
  if (sameText(current, next)) return null;

  await prisma.orderChange.create({
    data: { orderId: order.id, userId: null, userName: "Telegram", changes: [{ field: TELEGRAM_EDIT, from: current, to: next }] },
  });
  return { chatId: d.telegram.chatId, messageId: d.telegram.messageId };
}

/** A person looked at the edited message and the order needs no change. */
export async function markTelegramEditChecked(
  orderId: string,
  user: { id: string; name: string },
): Promise<{ ok: true; telegram: TelegramRef } | { ok: false; error: string }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { telegramChatId: true, telegramMessageId: true, changes: { orderBy: { createdAt: "desc" }, take: 1, select: { changes: true } } },
  });
  const waiting = (order?.changes[0]?.changes as OrderChangeLine[] | undefined)?.some((l) => l.field === TELEGRAM_EDIT);
  if (!order || !waiting) return { ok: false, error: "Nothing is waiting to be checked on this order." };
  await prisma.orderChange.create({
    data: { orderId, userId: user.id, userName: user.name, changes: [{ field: TELEGRAM_EDIT_CHECKED, from: "edited message", to: "checked, order is right" }] },
  });
  return { ok: true, telegram: telegramRefOf(order) };
}

function telegramRefOf(o: { telegramChatId: bigint | null; telegramMessageId: number | null }): TelegramRef {
  return o.telegramChatId !== null && o.telegramMessageId !== null ? { chatId: o.telegramChatId, messageId: o.telegramMessageId } : null;
}

/** The channel message an order came from, if any. */
export async function telegramRefOfOrder(orderId: string): Promise<TelegramRef> {
  const o = await prisma.order.findUnique({ where: { id: orderId }, select: { telegramChatId: true, telegramMessageId: true } });
  return o ? telegramRefOf(o) : null;
}

// --- part of an order comes back -------------------------------------------------
//
// A customer keeps some pieces and sends the rest back. Those pieces go back
// on the shelf and off the order; the order itself stays open with what was
// kept. What came back is written in the order's history. When everything
// comes back, that is the ordinary "Returned" status, not this.

export const PART_RETURN = "Returned to stock";
export const PART_RETURN_PRICE = "Collected after the return";

export type PartReturnResult = { ok: true } | { ok: false; error: string };

export async function returnPart(
  orderId: string,
  lines: { itemId: string; qty: number }[],
  newTotal: number | null,
  user: { id: string; name: string },
): Promise<PartReturnResult> {
  const wanted = new Map<string, number>();
  for (const l of lines) if (Number.isInteger(l.qty) && l.qty > 0) wanted.set(l.itemId, (wanted.get(l.itemId) ?? 0) + l.qty);
  if (wanted.size === 0) return { ok: false, error: "Enter how many pieces came back." };
  if (newTotal !== null && (!Number.isInteger(newTotal) || newTotal < 0 || newTotal > 100_000_000)) return { ok: false, error: "The amount is not a valid price." };

  try {
    return await orderTransaction(async (tx): Promise<PartReturnResult> => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
      if (!order) return { ok: false, error: "Order not found." };
      if (!order.stockTaken || order.stockReturned || CLOSED.includes(order.status) || order.status === "DRAFT" || order.status === "NEW") {
        return { ok: false, error: "Only a confirmed order can have pieces returned." };
      }
      const byId = new Map(order.items.map((i) => [i.id, i]));
      let back = 0;
      for (const [itemId, qty] of wanted) {
        const item = byId.get(itemId);
        if (!item) return { ok: false, error: "The order changed while you were looking at it. Reload and try again." };
        if (qty > item.qty) return { ok: false, error: `Only ${item.qty} of "${item.title}" are on this order.` };
        back += qty;
      }
      const pieces = order.items.reduce((a, i) => a + i.qty, 0);
      if (back >= pieces) return { ok: false, error: 'Everything is coming back. Set the order to "Returned" instead.' };

      // One event per partial return, so two returns of the same size are both recorded.
      const ref = `order-part-return:${orderId}:${Date.now()}`;
      await returnStock(tx, orderId, [...wanted].flatMap(([itemId, qty]) => {
        const v = byId.get(itemId)!.productVariantId;
        return v ? [{ productVariantId: v, qty }] : [];
      }), ref);

      const changes: OrderChangeLine[] = [];
      for (const [itemId, qty] of wanted) {
        const item = byId.get(itemId)!;
        const name = `${item.title} · ${item.size}`;
        changes.push({ field: PART_RETURN, from: `${name} × ${item.qty}`, to: item.qty - qty > 0 ? `${name} × ${item.qty - qty}` : "none kept" });
        if (item.qty - qty > 0) await tx.orderItem.update({ where: { id: itemId }, data: { qty: item.qty - qty } });
        else await tx.orderItem.delete({ where: { id: itemId } });
      }
      if (newTotal !== null && newTotal !== order.total) {
        changes.push({ field: PART_RETURN_PRICE, from: String(order.total), to: String(newTotal) });
        await tx.order.update({ where: { id: orderId }, data: { total: newTotal, ...split(newTotal) } });
        await syncSale(tx, orderId, user.id);
      }
      await tx.orderChange.create({ data: { orderId, userId: user.id, userName: user.name, changes } });
      return { ok: true };
    });
  } catch (e) {
    if (e instanceof BusyError) return { ok: false, error: "Someone else is changing this order. Try again in a moment." };
    throw e;
  }
}

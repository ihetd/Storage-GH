"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { DELIVERY_FEE } from "@/lib/shop";
import { GOVERNORATES, normalizeIraqiPhone } from "@/lib/shop-order";
import type { ActionResult } from "./types";

// Placing an order is the one thing a stranger can write to the database, so
// nothing from the browser is trusted: prices, names and stock are all looked
// up again here, and only variant ids and quantities are taken from the cart.

const orderSchema = z.object({
  name: z.string().trim().min(2, "اكتب الاسم.").max(80),
  phone: z.string().trim().min(1, "اكتب رقم الموبايل.").max(30),
  governorate: z.enum(GOVERNORATES, { message: "اختر المحافظة." }),
  address: z.string().trim().min(4, "اكتب العنوان: المنطقة وأقرب نقطة دالة.").max(300),
  note: z.string().trim().max(300).optional(),
  // Hidden field no person fills in; simple bots do.
  website: z.string().max(0).optional(),
  lines: z
    .array(z.object({ variantId: z.string().min(1).max(40), qty: z.number().int().min(1).max(10) }))
    .min(1, "سلتك فارغة.")
    .max(20),
});

export type PlaceOrderInput = z.input<typeof orderSchema>;
export type PlaceOrderResult =
  | { ok: true; number: number; total: number }
  | { ok: false; error: string; soldOut?: string[] };

class SoldOut extends Error {
  constructor(public variantId: string) {
    super("sold out");
  }
}

export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "تأكد من المعلومات." };
  }
  const data = parsed.data;

  const phone = normalizeIraqiPhone(data.phone);
  if (!phone) return { ok: false, error: "رقم الموبايل غير صحيح. مثال: 07712345678" };

  // The same variant twice in the request counts as one line.
  const wanted = new Map<string, number>();
  for (const l of data.lines) wanted.set(l.variantId, Math.min(10, (wanted.get(l.variantId) ?? 0) + l.qty));

  // A real customer does not place many orders in an hour; a script does.
  const recent = await prisma.order.count({
    where: { phone, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
  });
  if (recent >= 3) {
    return { ok: false, error: "استلمنا طلباتك. للمساعدة راسلنا على الواتساب." };
  }

  const variants = await prisma.productVariant.findMany({
    where: {
      id: { in: [...wanted.keys()] },
      product: { shopVisible: true, scheduled: false, price: { not: null } },
    },
    select: {
      id: true,
      label: true,
      product: { select: { name: true, shopTitle: true, shopSubtitle: true, price: true } },
    },
  });
  if (variants.length !== wanted.size) {
    const found = new Set(variants.map((v) => v.id));
    return {
      ok: false,
      error: "بعض المنتجات لم تعد متوفرة وتمت إزالتها من السلة.",
      soldOut: [...wanted.keys()].filter((id) => !found.has(id)),
    };
  }

  const items = variants.map((v) => ({
    productVariantId: v.id,
    title: v.product.shopTitle || v.product.name,
    subtitle: v.product.shopSubtitle,
    size: v.label,
    price: v.product.price ?? 0,
    qty: wanted.get(v.id) ?? 1,
  }));
  const subtotal = items.reduce((a, i) => a + i.price * i.qty, 0);
  const total = subtotal + DELIVERY_FEE;

  try {
    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          customerName: data.name,
          phone,
          governorate: data.governorate,
          address: data.address,
          note: data.note || null,
          subtotal,
          deliveryFee: DELIVERY_FEE,
          total,
          items: { create: items },
        },
        select: { id: true, number: true },
      });
      for (const item of items) {
        // Only succeeds while enough is on the shelf, so two customers buying
        // the last piece at the same moment cannot both get it.
        const took = await tx.productVariant.updateMany({
          where: { id: item.productVariantId, quantity: { gte: item.qty } },
          data: { quantity: { decrement: item.qty } },
        });
        if (took.count !== 1) throw new SoldOut(item.productVariantId);
        const after = await tx.productVariant.findUniqueOrThrow({
          where: { id: item.productVariantId },
          select: { quantity: true },
        });
        await tx.stockAdjustment.create({
          data: {
            productVariantId: item.productVariantId,
            delta: -item.qty,
            resultingQty: after.quantity,
            source: "STORE_ORDER",
            externalRef: `order:${created.id}`,
          },
        });
      }
      return created;
    });

    revalidatePath("/dashboard/orders");
    revalidatePath("/");
    return { ok: true, number: order.number, total };
  } catch (e) {
    if (e instanceof SoldOut) {
      return {
        ok: false,
        error: "أحد القياسات نفد وتمت إزالته من السلة. راجع السلة ثم أكمل الطلب.",
        soldOut: [e.variantId],
      };
    }
    throw e;
  }
}

// --- Staff side -------------------------------------------------------------

const STATUSES = ["NEW", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "RETURNED"] as const;
type Status = (typeof STATUSES)[number];
const GIVES_STOCK_BACK: Status[] = ["CANCELLED", "RETURNED"];

export async function setOrderStatus(orderId: string, status: string): Promise<ActionResult> {
  await requireRole(["ADMIN"]);
  if (!STATUSES.includes(status as Status)) return { error: "Unknown status." };
  const next = status as Status;

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true, stockReturned: true, items: { select: { productVariantId: true, qty: true } } },
    });
    if (!order) return { error: "Order not found." };
    if (order.stockReturned && !GIVES_STOCK_BACK.includes(next)) {
      // Its pieces are back on the shelf and may have been sold again.
      return { error: "This order was cancelled and its stock returned. Ask the customer to order again." };
    }

    const giveBack = GIVES_STOCK_BACK.includes(next) && !order.stockReturned;
    if (giveBack) {
      for (const item of order.items) {
        if (!item.productVariantId) continue;
        const v = await tx.productVariant.update({
          where: { id: item.productVariantId },
          data: { quantity: { increment: item.qty } },
          select: { quantity: true },
        });
        await tx.stockAdjustment.create({
          data: {
            productVariantId: item.productVariantId,
            delta: item.qty,
            resultingQty: v.quantity,
            source: "STORE_RETURN",
            externalRef: `order-return:${orderId}`,
          },
        });
      }
    }
    await tx.order.update({
      where: { id: orderId },
      data: { status: next, ...(giveBack ? { stockReturned: true } : {}) },
    });
    return {};
  });

  revalidatePath("/dashboard/orders");
  revalidatePath("/");
  return result;
}

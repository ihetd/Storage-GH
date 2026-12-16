"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { DELIVERY_FEE } from "@/lib/shop";
import { GOVERNORATES, normalizeIraqiPhone } from "@/lib/shop-order";
import { BusyError, SoldOutError, orderTransaction, takeStock } from "@/lib/orders/stock";

// The public store's checkout. This is the one thing a stranger can write to
// the database, so nothing from the browser is trusted: prices, names and
// stock are all looked up again here, and only variant ids and quantities are
// taken from the cart.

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

const MAX_ORDERS_PER_PHONE_PER_HOUR = 3;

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
    where: { phone, source: "STORE", createdAt: { gt: new Date(Date.now() - 3_600_000) } },
  });
  if (recent >= MAX_ORDERS_PER_PHONE_PER_HOUR) {
    return { ok: false, error: "استلمنا طلباتك. للمساعدة راسلنا على الواتساب." };
  }

  const variants = await prisma.productVariant.findMany({
    where: {
      id: { in: [...wanted.keys()] },
      product: { shopVisible: true, scheduled: false, archived: false, price: { not: null } },
    },
    select: {
      id: true,
      label: true,
      product: { select: { name: true, shopTitle: true, shopSubtitle: true, price: true, costPrice: true } },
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
    cost: v.product.costPrice,
    qty: wanted.get(v.id) ?? 1,
  }));
  const subtotal = items.reduce((a, i) => a + i.price * i.qty, 0);
  const total = subtotal + DELIVERY_FEE;

  try {
    const order = await orderTransaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          source: "STORE",
          status: "NEW",
          stockTaken: true,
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
      await takeStock(tx, created.id, items);
      return created;
    });

    revalidatePath("/orders");
    revalidatePath("/");
    return { ok: true, number: order.number, total };
  } catch (e) {
    if (e instanceof SoldOutError) {
      return {
        ok: false,
        error: "أحد القياسات نفد وتمت إزالته من السلة. راجع السلة ثم أكمل الطلب.",
        soldOut: [e.variantId],
      };
    }
    if (e instanceof BusyError) return { ok: false, error: "الموقع مشغول الآن. حاول مرة أخرى بعد لحظات." };
    throw e;
  }
}

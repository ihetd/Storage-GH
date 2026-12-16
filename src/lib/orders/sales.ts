import type { Prisma } from "@prisma/client";
import { todayBaghdad } from "@/lib/money";
import { orderTransaction } from "./stock";

// When orders go out in a delivery file, what they bring in is entered in the
// Money section: the order's total less the delivery fee, added up in ONE
// "money in" row per export day.
//
// - Counted from the first export. Sending an order again adds nothing.
// - While it counts, the row always holds the order's current amount: a price
//   edit or a piece sent back moves the row by the difference.
// - A cancelled or returned order is taken off the row again.
// - Every change runs inside the order's own transaction, so an order and the
//   money it stands for can never disagree.

export const SALES_CATEGORY = "بيع";
const SOLD = ["CONFIRMED", "SHIPPED", "DELIVERED"];

type Tx = Prisma.TransactionClient;

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const noteFor = (count: number, key: string) => {
  const [y, m, d] = (key.split(":").at(-1) ?? "").split("-");
  return `طلبات التوصيل · ${count} طلب · ${Number(d)}/${Number(m)}/${y}`;
};

/**
 * Make the Money row agree with this order as it is now. Safe to call after
 * any change and any number of times; it moves only the difference.
 */
export async function syncSale(tx: Tx, orderId: string, userId?: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: { status: true, subtotal: true, exportedAt: true, salesEntryId: true, salesAmount: true },
  });
  if (!order) return;

  const counts = order.salesEntryId !== null || order.exportedAt !== null;
  const wanted = counts && SOLD.includes(order.status) ? order.subtotal : 0;
  const diff = wanted - order.salesAmount;
  if (diff === 0) return;

  let entry: { id: string; amount: number; autoKey: string | null; createdById: string; deletedAt: Date | null } | null = null;
  if (order.salesEntryId) {
    await tx.$queryRaw`SELECT id FROM "MoneyEntry" WHERE id = ${order.salesEntryId} FOR UPDATE`;
    entry = await tx.moneyEntry.findUnique({
      where: { id: order.salesEntryId },
      select: { id: true, amount: true, autoKey: true, createdById: true, deletedAt: true },
    });
  }

  if (!entry || entry.deletedAt) {
    // Nothing to take money off: the row is gone and so is this order's part of it.
    if (diff < 0) {
      await tx.order.update({ where: { id: orderId }, data: { salesAmount: wanted } });
      return;
    }
    const key = entry?.autoKey ?? `sales:${todayBaghdad()}`;
    // One at a time per day, so two exports at once cannot open two rows.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const open = await tx.moneyEntry.findFirst({
      where: { autoKey: key, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, amount: true, autoKey: true, createdById: true, deletedAt: true },
    });
    const old: typeof entry = entry;
    entry = null;
    if (open) {
      await tx.$queryRaw`SELECT id FROM "MoneyEntry" WHERE id = ${open.id} FOR UPDATE`;
      const fresh = await tx.moneyEntry.findUniqueOrThrow({ where: { id: open.id }, select: { id: true, amount: true, autoKey: true, createdById: true, deletedAt: true } });
      // While we waited for it, its last order may have come back and closed it.
      if (!fresh.deletedAt) entry = fresh;
    }
    if (!entry) {
      const by = userId ?? old?.createdById ?? (await tx.user.findFirstOrThrow({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } })).id;
      entry = await tx.moneyEntry.create({
        data: { direction: "IN", amount: 0, category: SALES_CATEGORY, note: noteFor(0, key), date: day(key.split(":").at(-1)!), createdById: by, autoKey: key },
        select: { id: true, amount: true, autoKey: true, createdById: true, deletedAt: true },
      });
    }
  }

  await tx.order.update({ where: { id: orderId }, data: { salesEntryId: entry.id, salesAmount: wanted } });
  const count = await tx.order.count({ where: { salesEntryId: entry.id, salesAmount: { gt: 0 } } });
  const amount = Math.max(0, entry.amount + diff);
  await tx.moneyEntry.update({
    where: { id: entry.id },
    data: count === 0 || amount === 0 ? { deletedAt: new Date() } : { amount, note: noteFor(count, entry.autoKey ?? "") },
  });
}

/**
 * Mark these confirmed orders as sent and enter them in Money, all or nothing.
 * Returns the ones this call really claimed: if two people export at the same
 * moment, each order lands in exactly one file and is counted once.
 */
export async function claimForExport(ids: string[], userId: string): Promise<{ at: Date; ids: string[] }> {
  const at = new Date();
  const claimed = await orderTransaction(async (tx) => {
    // Lock every order first, in one fixed order, before touching the Money row.
    const sorted = [...ids].sort();
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ANY(${sorted}) ORDER BY id FOR UPDATE`;
    // The update itself says which rows it changed. Comparing times afterwards
    // is not enough: two exports in the same millisecond would both "own" them.
    const rows = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "Order" SET "exportedAt" = ${at.toISOString()}::timestamptz AT TIME ZONE 'UTC', "updatedAt" = now() AT TIME ZONE 'UTC'
      WHERE id = ANY(${sorted}) AND "status" = 'CONFIRMED' AND "exportedAt" IS NULL
      RETURNING id`;
    const mine = rows.map((r) => r.id).sort();
    for (const id of mine) await syncSale(tx, id, userId);
    return mine;
  });
  return { at, ids: claimed };
}

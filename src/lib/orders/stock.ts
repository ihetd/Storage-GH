import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// The only two places order stock moves. `ref` names the event in the stock
// history; one event may move a given size only once (unique index), which is
// what stops the same event being applied twice. Both run inside the caller's
// transaction, so an order and its stock change succeed or fail together.

export type StockLine = { productVariantId: string; qty: number };

export class SoldOutError extends Error {
  constructor(public readonly variantId: string) {
    super(`Not enough stock for variant ${variantId}`);
  }
}

export class BusyError extends Error {
  constructor() {
    super("The order or its stock is being changed by someone else right now.");
  }
}

/**
 * Run an order change in one transaction that cannot wait forever.
 *
 * Two changes that touch the same order or the same size queue behind each
 * other on a row lock. Without a limit, a stalled one would hold the rest
 * until the request died. With lock_timeout the waiter gives up after a few
 * seconds, everything it did is rolled back, and it is tried once more before
 * the person is told to try again.
 */
export async function orderTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '4s'`;
          return fn(tx);
        },
        { maxWait: 8000, timeout: 15000 },
      );
    } catch (e) {
      if (!isLockTrouble(e)) throw e;
      if (attempt >= 1) throw new BusyError();
    }
  }
}

// 55P03 lock_not_available, 40P01 deadlock_detected, 40001 serialization_failure;
// P2034 is Prisma's own name for a write conflict or deadlock, P2028 for a
// transaction that ran out of time.
function isLockTrouble(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2034" || e.code === "P2028") return true;
    const pg = (e.meta as { code?: string } | undefined)?.code;
    return pg === "55P03" || pg === "40P01" || pg === "40001";
  }
  const text = e instanceof Error ? e.message : "";
  return /55P03|40P01|lock timeout|deadlock detected/i.test(text);
}

/** Merge repeated variants into one line each, in a fixed order. */
export function mergeLines(lines: StockLine[]): StockLine[] {
  const byVariant = new Map<string, number>();
  for (const l of lines) byVariant.set(l.productVariantId, (byVariant.get(l.productVariantId) ?? 0) + l.qty);
  // Always the same order, so two orders sharing sizes lock them in the same
  // sequence and cannot deadlock each other.
  return [...byVariant]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([productVariantId, qty]) => ({ productVariantId, qty }));
}

/**
 * Take stock for an order. Each update succeeds only while enough is on the
 * shelf, so two orders racing for the last piece cannot both get it; the loser
 * throws SoldOutError and the whole transaction rolls back.
 */
export async function takeStock(tx: Prisma.TransactionClient, orderId: string, lines: StockLine[], ref = `order:${orderId}`) {
  for (const line of mergeLines(lines)) {
    const took = await tx.productVariant.updateMany({
      where: { id: line.productVariantId, quantity: { gte: line.qty } },
      data: { quantity: { decrement: line.qty } },
    });
    if (took.count !== 1) throw new SoldOutError(line.productVariantId);
    const after = await tx.productVariant.findUniqueOrThrow({
      where: { id: line.productVariantId },
      select: { quantity: true },
    });
    await tx.stockAdjustment.create({
      data: {
        productVariantId: line.productVariantId,
        delta: -line.qty,
        resultingQty: after.quantity,
        source: "STORE_ORDER",
        externalRef: ref,
      },
    });
  }
}

/** Put an order's pieces back on the shelf (cancelled or returned). */
export async function returnStock(tx: Prisma.TransactionClient, orderId: string, lines: StockLine[], ref = `order-return:${orderId}`) {
  for (const line of mergeLines(lines)) {
    const after = await tx.productVariant.update({
      where: { id: line.productVariantId },
      data: { quantity: { increment: line.qty } },
      select: { quantity: true },
    });
    await tx.stockAdjustment.create({
      data: {
        productVariantId: line.productVariantId,
        delta: line.qty,
        resultingQty: after.quantity,
        source: "STORE_RETURN",
        externalRef: ref,
      },
    });
  }
}

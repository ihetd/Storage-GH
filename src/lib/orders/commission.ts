import type { Prisma } from "@prisma/client";
import { COMMISSION_NAME, todayBaghdad } from "@/lib/money";

// One person is paid a fixed amount for every order he posted in the channel
// that a person then confirmed. The amount collects in ONE Money row per
// month, shown under "يوسف يطلب", and is paid with the usual repay button.
//
// - Counted when the order is confirmed, never when it is only posted.
// - Taken off again when the order is cancelled or returned, as long as that
//   month's row has not been paid.
// - Both run inside the order's own transaction, so an order and its
//   commission can never disagree.

export const COMMISSION = {
  /** The name on the Money card. */
  name: COMMISSION_NAME,
  /** Dinars per confirmed order. */
  perOrder: 1000,
  category: "مبلغ ردود",
  /**
   * How Telegram spells him in the channel's author signature. The name must
   * come FIRST: "حسين يوسف" or "Hussein Yousif" is a different person.
   */
  sender: /^\s*(yousef|yousif|youssef|yusuf|yusef|يوسف)(?![\p{L}])/iu,
} as const;

type Tx = Prisma.TransactionClient;

export const earnsCommission = (sender: string | null | undefined) => !!sender && COMMISSION.sender.test(sender);

/** month is "YYYY-MM"; written as 12/2026 so it reads the same inside Arabic text. */
const noteFor = (amount: number, month: string) => {
  const [y, m] = month.split("-");
  return `ردود ${COMMISSION.name} · ${Math.round(amount / COMMISSION.perOrder)} طلب · شهر ${Number(m)}/${y}`;
};

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Count a just-confirmed order. Does nothing for other senders or a second call. */
export async function addCommission(tx: Tx, orderId: string, userId: string): Promise<void> {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { sender: true, commissionEntryId: true } });
  if (!order || order.commissionEntryId || !earnsCommission(order.sender)) return;

  const today = todayBaghdad();
  const month = today.slice(0, 7);
  const key = `commission:${COMMISSION.name}:${month}`;
  // One at a time per month, so two confirms at once cannot open two rows.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

  const open = await tx.moneyEntry.findFirst({
    where: { autoKey: key, deletedAt: null, repaidAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, amount: true },
  });
  let entryId: string;
  if (open) {
    const amount = open.amount + COMMISSION.perOrder;
    await tx.moneyEntry.update({ where: { id: open.id }, data: { amount, note: noteFor(amount, month) } });
    entryId = open.id;
  } else {
    // A row already paid this month stays closed; later orders open a new one.
    const made = await tx.moneyEntry.create({
      data: {
        direction: "OUT",
        amount: COMMISSION.perOrder,
        category: COMMISSION.category,
        note: noteFor(COMMISSION.perOrder, month),
        date: day(today),
        createdById: userId,
        paidBy: COMMISSION.name,
        autoKey: key,
      },
      select: { id: true },
    });
    entryId = made.id;
  }
  await tx.order.update({ where: { id: orderId }, data: { commissionEntryId: entryId } });
}

/** Take a cancelled or returned order's commission off again, unless it was already paid. */
export async function removeCommission(tx: Tx, orderId: string): Promise<void> {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { commissionEntryId: true } });
  if (!order?.commissionEntryId) return;

  await tx.$queryRaw`SELECT id FROM "MoneyEntry" WHERE id = ${order.commissionEntryId} FOR UPDATE`;
  const entry = await tx.moneyEntry.findUnique({
    where: { id: order.commissionEntryId },
    select: { id: true, amount: true, autoKey: true, deletedAt: true, repaidAt: true, repayments: { select: { amount: true } } },
  });
  // Already paid (or removed by a person): what was paid stays paid.
  if (!entry || entry.deletedAt || entry.repaidAt) return;

  const paid = entry.repayments.reduce((a, r) => a + r.amount, 0);
  const amount = entry.amount - COMMISSION.perOrder;
  if (amount < paid) return; // part-paid beyond what would be left: leave it
  const month = entry.autoKey?.split(":").at(-1) ?? "";
  await tx.moneyEntry.update({
    where: { id: entry.id },
    data:
      amount <= 0
        ? { deletedAt: new Date() }
        : { amount, note: noteFor(amount, month), ...(paid > 0 && amount === paid ? { repaidAt: day(todayBaghdad()) } : {}) },
  });
  await tx.order.update({ where: { id: orderId }, data: { commissionEntryId: null } });
}

// Profit by month, worked out from the orders themselves.
//
//   collected - delivery - product cost            = raw profit
//   raw profit - advertising - reply commission    = net profit
//
// An order counts in the month it was written (shop calendar) while it is
// confirmed, shipped or delivered. Advertising is the Money rows filed under
// "إعلانات", whoever paid them. The reply commission is counted per order.
import { prisma } from "@/lib/prisma";
import { COMMISSION } from "@/lib/orders/commission";

export const AD_CATEGORY = "إعلانات";
/** Order states that are a sale. Drafts, unconfirmed, cancelled and returned are not. */
export const SOLD = ["CONFIRMED", "SHIPPED", "DELIVERED"] as const;

export type MonthInput = {
  month: string;
  orders: number;
  pieces: number;
  /** Pieces whose cost is not known; they count as costing nothing. */
  uncosted: number;
  collected: number;
  delivery: number;
  cost: number;
  ads: number;
  replyOrders: number;
};

export type MonthProfit = MonthInput & {
  replies: number;
  raw: number;
  net: number;
  /** Per piece sold; null in a month with no pieces. */
  adsPerPiece: number | null;
  netPerPiece: number | null;
};

export function profitOf(m: MonthInput): MonthProfit {
  const replies = m.replyOrders * COMMISSION.perOrder;
  const raw = m.collected - m.delivery - m.cost;
  const net = raw - m.ads - replies;
  const per = (n: number) => (m.pieces > 0 ? Math.round(n / m.pieces) : null);
  return { ...m, replies, raw, net, adsPerPiece: per(m.ads), netPerPiece: per(net) };
}

type N = bigint | number | null;
const num = (n: N) => Number(n ?? 0);

/** Every month that has a sale or advertising, newest first. */
export async function monthlyProfit(): Promise<MonthProfit[]> {
  const [orders, items, ads] = await Promise.all([
    prisma.$queryRaw<{ month: string; orders: N; collected: N; delivery: N; reply: N }[]>`
      SELECT to_char(o."createdAt" + interval '3 hours', 'YYYY-MM') AS month,
             COUNT(*) AS orders, SUM(o."total") AS collected, SUM(o."deliveryFee") AS delivery,
             COUNT(o."commissionEntryId") AS reply
      FROM "Order" o
      WHERE o."status" IN ('CONFIRMED', 'SHIPPED', 'DELIVERED')
      GROUP BY 1`,
    prisma.$queryRaw<{ month: string; pieces: N; cost: N; uncosted: N }[]>`
      SELECT to_char(o."createdAt" + interval '3 hours', 'YYYY-MM') AS month,
             SUM(i."qty") AS pieces,
             SUM(i."qty" * COALESCE(i."cost", 0)) AS cost,
             SUM(CASE WHEN i."cost" IS NULL THEN i."qty" ELSE 0 END) AS uncosted
      FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId"
      WHERE o."status" IN ('CONFIRMED', 'SHIPPED', 'DELIVERED')
      GROUP BY 1`,
    prisma.$queryRaw<{ month: string; amount: N }[]>`
      SELECT to_char("date", 'YYYY-MM') AS month, SUM("amount") AS amount
      FROM "MoneyEntry"
      WHERE "deletedAt" IS NULL AND "direction" = 'OUT' AND "category" = ${AD_CATEGORY}
      GROUP BY 1`,
  ]);

  const blank = (month: string): MonthInput => ({ month, orders: 0, pieces: 0, uncosted: 0, collected: 0, delivery: 0, cost: 0, ads: 0, replyOrders: 0 });
  const months = new Map<string, MonthInput>();
  const at = (month: string) => {
    let m = months.get(month);
    if (!m) months.set(month, (m = blank(month)));
    return m;
  };
  for (const r of orders) Object.assign(at(r.month), { orders: num(r.orders), collected: num(r.collected), delivery: num(r.delivery), replyOrders: num(r.reply) });
  for (const r of items) Object.assign(at(r.month), { pieces: num(r.pieces), cost: num(r.cost), uncosted: num(r.uncosted) });
  for (const r of ads) at(r.month).ads = num(r.amount);

  return [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)).map(profitOf);
}

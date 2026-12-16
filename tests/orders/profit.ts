// Profit: the sums themselves, then the same numbers read back from real orders.
import { prisma } from "@/lib/prisma";
import { draftFromMessage } from "@/lib/orders/intake";
import { changeStatus, confirmDraft, createDraft, returnPart } from "@/lib/orders/service";
import { monthlyProfit, profitOf } from "@/lib/profit";
import { shopDay } from "@/lib/orders/days";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed += 1;
};
const CHAT = BigInt(-1009990077);
const base = { month: "2026-12", orders: 0, pieces: 0, uncosted: 0, collected: 0, delivery: 0, cost: 0, ads: 0, replyOrders: 0 };

async function main() {
  process.env.TELEGRAM_API_BASE = "http://127.0.0.1:9";

  // The owner's own example: 50,000 of advertising over 10 pieces is 5,000 a piece.
  const ex = profitOf({ ...base, orders: 5, pieces: 10, collected: 300000, delivery: 25000, cost: 130320, ads: 50000, replyOrders: 3 });
  check(ex.adsPerPiece === 5000, "50,000 advertising over 10 pieces is 5,000 a piece");
  check(ex.raw === 300000 - 25000 - 130320, "raw profit = collected - delivery - product cost");
  check(ex.replies === 3000 && ex.net === ex.raw - 50000 - 3000, "net profit takes advertising and 1,000 a reply order off");
  check(ex.netPerPiece === Math.round(ex.net / 10), "net profit a piece");
  const none = profitOf({ ...base, ads: 20000 });
  check(none.adsPerPiece === null && none.netPerPiece === null && none.net === -20000, "a month with advertising and no sales is a loss, with nothing per piece");
  const loss = profitOf({ ...base, orders: 1, pieces: 1, collected: 20000, delivery: 5000, cost: 28431 });
  check(loss.raw === -13431 && loss.net === -13431, "selling under cost shows as a loss");

  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  const who = { id: admin.id, name: "tester" };
  const [a, b] = await prisma.productVariant.findMany({ where: { quantity: { gte: 4 }, product: { scheduled: false, archived: false } }, take: 2, distinct: ["productId"], include: { product: true } });
  const before = { a: a.product.costPrice, b: b.product.costPrice };
  await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
  await prisma.moneyEntry.deleteMany({ where: { note: "profit-test" } });
  await prisma.product.update({ where: { id: a.productId }, data: { costPrice: 13032 } });
  await prisma.product.update({ where: { id: b.productId }, data: { costPrice: 19993 } });
  const month = shopDay().slice(0, 7);
  const now = async () => (await monthlyProfit()).find((m) => m.month === month) ?? profitOf({ ...base, month });
  try {
    const start = await now();
    const input = (items: { variantId: string; qty: number }[], price: number, phone: string) => ({ items, type: "DEFAULT", price, phone, phone2: "", governorate: "بغداد", area: "كرادة", address: "كرادة", note: "" });

    const d1 = await createDraft(draftFromMessage("x\n07700000771\nبغداد كرادة\nالحساب الكلي 75,000", "TELEGRAM", { chatId: CHAT, messageId: 1, sender: "Yousef" }));
    const afterDraft = await now();
    check(afterDraft.orders === start.orders && afterDraft.collected === start.collected, "a draft is not a sale");

    await confirmDraft(d1.id, input([{ variantId: a.id, qty: 2 }, { variantId: b.id, qty: 1 }], 75000, "07700000771"), admin.id);
    const lines = await prisma.orderItem.findMany({ where: { orderId: d1.id } });
    check(lines.find((l) => l.productVariantId === a.id)?.cost === 13032 && lines.find((l) => l.productVariantId === b.id)?.cost === 19993, "each line keeps what the piece cost");
    const one = await now();
    check(one.orders === start.orders + 1 && one.pieces === start.pieces + 3, "a confirmed order counts: 1 order, 3 pieces");
    check(one.collected === start.collected + 75000 && one.delivery === start.delivery + 5000, "75,000 collected, 5,000 of it delivery");
    check(one.cost === start.cost + 2 * 13032 + 19993, "product cost = 2 x 13,032 + 19,993");
    check(one.raw === start.raw + 75000 - 5000 - 46057, "raw profit moved by 23,943");
    check(one.replyOrders === start.replyOrders + 1 && one.replies === start.replies + 1000, "Yousef's order adds 1,000 of replies");

    await prisma.product.update({ where: { id: a.productId }, data: { costPrice: 99999 } });
    check((await now()).cost === one.cost, "changing a product's cost later does not rewrite a past order");
    await prisma.product.update({ where: { id: a.productId }, data: { costPrice: 13032 } });

    await prisma.moneyEntry.create({ data: { direction: "OUT", amount: 50000, category: "إعلانات", note: "profit-test", date: new Date(`${shopDay()}T00:00:00.000Z`), createdById: admin.id, paidBy: "حسين" } });
    const withAds = await now();
    check(withAds.ads === one.ads + 50000 && withAds.net === one.net - 50000, "advertising comes off the net profit, even when a partner paid it");
    await prisma.moneyEntry.create({ data: { direction: "OUT", amount: 70000, category: "إيجار", note: "profit-test", date: new Date(`${shopDay()}T00:00:00.000Z`), createdById: admin.id } });
    check((await now()).net === withAds.net, "other Money rows are left out");

    await returnPart(d1.id, [{ itemId: lines.find((l) => l.productVariantId === a.id)!.id, qty: 1 }], 50000, who);
    const part = await now();
    check(part.pieces === withAds.pieces - 1 && part.cost === withAds.cost - 13032 && part.collected === withAds.collected - 25000, "a piece sent back leaves the count, the cost and the money");

    const d2 = await createDraft(draftFromMessage("y\n07700000772\nبغداد كرادة\nالحساب الكلي 30,000", "TELEGRAM", { chatId: CHAT, messageId: 2 }));
    await confirmDraft(d2.id, input([{ variantId: b.id, qty: 1 }], 30000, "07700000772"), admin.id);
    const two = await now();
    check(two.orders === part.orders + 1 && two.replyOrders === part.replyOrders, "an order from someone else adds no reply money");
    await changeStatus(d2.id, "CANCELLED");
    const cancelled = await now();
    check(cancelled.orders === part.orders && cancelled.raw === part.raw, "a cancelled order leaves the profit");
    await changeStatus(d1.id, "RETURNED");
    const back = await now();
    check(back.orders === start.orders && back.raw === start.raw && back.replies === start.replies, "a returned order leaves it too, with its reply money");
  } finally {
    await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
    await prisma.moneyEntry.deleteMany({ where: { OR: [{ note: "profit-test" }, { autoKey: { startsWith: "commission:" }, amount: 0 }] } });
    await prisma.product.update({ where: { id: a.productId }, data: { costPrice: before.a } });
    await prisma.product.update({ where: { id: b.productId }, data: { costPrice: before.b } });
    const stock = await prisma.productVariant.findMany({ where: { id: { in: [a.id, b.id] } } });
    check(stock.find((v) => v.id === a.id)?.quantity === a.quantity && stock.find((v) => v.id === b.id)?.quantity === b.quantity, "stock is back where it started");
  }
  console.log(failed ? `\n${failed} FAILED` : "\nPASS");
  process.exit(failed ? 1 : 0);
}
main();

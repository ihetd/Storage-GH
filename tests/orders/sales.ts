// Exported orders are entered in Money, and taken off again when they come back.
import { prisma } from "@/lib/prisma";
import { draftFromMessage } from "@/lib/orders/intake";
import { changeStatus, confirmDraft, createDraft, editOrder, returnPart, sendToDeliveryAgain } from "@/lib/orders/service";
import { claimForExport } from "@/lib/orders/sales";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed += 1;
};
const CHAT = BigInt(-1009990088);

async function main() {
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("local database only");
  process.env.TELEGRAM_API_BASE = "http://127.0.0.1:9";
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  const who = { id: admin.id, name: "tester" };
  const [a, b] = await prisma.productVariant.findMany({ where: { quantity: { gte: 6 }, product: { scheduled: false, archived: false } }, take: 2 });
  const wipe = async () => {
    const rows = await prisma.order.findMany({ where: { telegramChatId: CHAT, salesEntryId: { not: null } }, select: { salesEntryId: true } });
    await prisma.moneyEntry.deleteMany({ where: { id: { in: rows.map((r) => r.salesEntryId!) } } });
    await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
  };
  await wipe();
  let n = 0;
  const order = async (price: number, items = [{ variantId: a.id, qty: 2 }, { variantId: b.id, qty: 1 }]) => {
    n += 1;
    const phone = `0770000088${n}`;
    const d = await createDraft(draftFromMessage(`x\n${phone}\nبغداد كرادة\nالحساب الكلي ${price}`, "TELEGRAM", { chatId: CHAT, messageId: n }));
    const c = await confirmDraft(d.id, { items, type: "DEFAULT", price, phone, phone2: "", governorate: "بغداد", area: "كرادة", address: "كرادة", note: "" }, admin.id);
    if (!c.ok) throw new Error("could not confirm");
    return d.id;
  };
  const row = async (id: string) => {
    const o = await prisma.order.findUniqueOrThrow({ where: { id }, select: { salesEntryId: true, salesAmount: true } });
    const e = o.salesEntryId ? await prisma.moneyEntry.findUnique({ where: { id: o.salesEntryId } }) : null;
    return { ...o, entry: e && !e.deletedAt ? e : null };
  };
  try {
    const o1 = await order(75000);
    const o2 = await order(30000);
    const o3 = await order(50000);
    check((await row(o1)).salesEntryId === null, "a confirmed order is not in Money before it is exported");

    const first = await claimForExport([o1, o2], admin.id);
    const r1 = await row(o1);
    check(first.ids.length === 2 && r1.salesAmount === 70000 && (await row(o2)).salesAmount === 25000, "exporting enters each order less 5,000: 70,000 and 25,000");
    check(r1.entry?.direction === "IN" && r1.entry.category === "بيع" && r1.entry.amount === 95000 && r1.entry.paidBy === null, "one money-in row under بيع holds both: 95,000");
    check(/2 طلب/.test(r1.entry?.note ?? ""), "the row says how many orders it holds");
    check((await prisma.order.count({ where: { exportedAt: first.at } })) === 2, "the file's own time finds its orders again (Last file)");
    check((await row(o2)).salesEntryId === r1.salesEntryId, "both orders share the day's row");

    const again = await claimForExport([o1, o2], admin.id);
    check(again.ids.length === 0 && (await row(o1)).entry?.amount === 95000, "exporting the same orders again adds nothing");

    await claimForExport([o3], admin.id);
    const r3 = await row(o3);
    check(r3.salesEntryId === r1.salesEntryId && r3.entry?.amount === 140000 && /3 طلب/.test(r3.entry.note ?? ""), "a second file the same day joins the same row: 140,000");

    await sendToDeliveryAgain(o3, who);
    await claimForExport([o3], admin.id);
    check((await row(o3)).entry?.amount === 140000, "sending an order to delivery again does not count it twice");

    await editOrder(o2, { items: [{ variantId: b.id, qty: 1 }], type: "DEFAULT", price: 40000, phone: "07700000882", phone2: "", governorate: "بغداد", area: "كرادة", address: "كرادة", note: "", customerName: "علي" }, who);
    check((await row(o2)).salesAmount === 35000 && (await row(o1)).entry?.amount === 150000, "a price edit moves the row by the difference: 150,000");

    const items = await prisma.orderItem.findMany({ where: { orderId: o1 } });
    await returnPart(o1, [{ itemId: items.find((i) => i.productVariantId === a.id)!.id, qty: 1 }], 50000, who);
    check((await row(o1)).salesAmount === 45000 && (await row(o1)).entry?.amount === 125000, "a piece sent back with a new amount: 125,000");

    await changeStatus(o3, "CANCELLED");
    const c3 = await row(o3);
    check(c3.salesAmount === 0 && c3.entry?.amount === 80000 && /2 طلب/.test(c3.entry.note ?? ""), "a cancelled order is taken off: 80,000, 2 orders");
    await changeStatus(o3, "CANCELLED");
    check((await row(o1)).entry?.amount === 80000, "cancelling twice takes it off once");

    await changeStatus(o1, "SHIPPED");
    await changeStatus(o1, "DELIVERED");
    check((await row(o1)).entry?.amount === 80000, "shipped and delivered change nothing in Money");
    await changeStatus(o1, "RETURNED");
    check((await row(o2)).entry?.amount === 35000, "a returned order is taken off: 35,000");
    await changeStatus(o2, "CANCELLED");
    const gone = await prisma.moneyEntry.findUnique({ where: { id: r1.salesEntryId! } });
    check(gone?.deletedAt !== null, "when every order is back, the row leaves Money");

    const o4 = await order(20000);
    await claimForExport([o4], admin.id);
    const r4 = await row(o4);
    check(r4.entry?.amount === 15000 && r4.salesEntryId !== r1.salesEntryId, "a later export the same day opens a fresh row: 15,000");

    const o5 = await order(60000);
    await changeStatus(o5, "CANCELLED");
    check((await row(o5)).salesEntryId === null, "cancelling an order that never went out touches nothing in Money");

    const [x, y] = [await order(25000), await order(35000)];
    const both = await Promise.all([claimForExport([x, y], admin.id), claimForExport([x, y], admin.id)]);
    check(both[0].ids.length + both[1].ids.length === 2 && (await row(x)).entry?.amount === 15000 + 20000 + 30000, "two people exporting at once count each order once");
  } finally {
    const stockBack = await prisma.order.findMany({ where: { telegramChatId: CHAT, status: { in: ["CONFIRMED", "SHIPPED", "DELIVERED"] } }, select: { id: true } });
    for (const o of stockBack) await changeStatus(o.id, "CANCELLED");
    await wipe();
    const now = await prisma.productVariant.findMany({ where: { id: { in: [a.id, b.id] } } });
    check(now.every((v) => v.quantity === (v.id === a.id ? a.quantity : b.quantity)), "stock is back where it started");
  }
  console.log(failed ? `\n${failed} FAILED` : "\nPASS");
  process.exit(failed ? 1 : 0);
}
main();

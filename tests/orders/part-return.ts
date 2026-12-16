// Part of an order comes back: those pieces return to the shelf, the rest stays.
import { prisma } from "@/lib/prisma";
import { draftFromMessage } from "@/lib/orders/intake";
import { PART_RETURN, changeStatus, confirmDraft, createDraft, returnPart } from "@/lib/orders/service";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed += 1;
};
const CHAT = BigInt(-1009990011);

async function main() {
  process.env.TELEGRAM_API_BASE = "http://127.0.0.1:9";
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  const who = { id: admin.id, name: "tester" };
  const [a, b] = await prisma.productVariant.findMany({ where: { quantity: { gte: 4 }, product: { scheduled: false, archived: false } }, take: 2 });
  const qty = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).quantity;
  await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
  const d = await createDraft(draftFromMessage("x\n07700000221\nبغداد كرادة\nالحساب الكلي 75,000", "TELEGRAM", { chatId: CHAT, messageId: 1 }));
  try {
    const draft = await prisma.order.findUniqueOrThrow({ where: { id: d.id } });
    check(draft.deliveryFee === 5000 && draft.subtotal === 70000 && draft.total === 75000, "a new order is split into products and 5,000 delivery");

    const input = { items: [{ variantId: a.id, qty: 2 }, { variantId: b.id, qty: 1 }], type: "DEFAULT", price: 75000, phone: "07700000221", phone2: "", governorate: "بغداد", area: "كرادة", address: "كرادة", note: "" };
    const c = await confirmDraft(d.id, input, admin.id);
    check(c.ok && (await qty(a.id)) === a.quantity - 2 && (await qty(b.id)) === b.quantity - 1, "confirming takes 2 + 1 pieces");
    const items = await prisma.orderItem.findMany({ where: { orderId: d.id } });
    const itemA = items.find((i) => i.productVariantId === a.id)!;
    const itemB = items.find((i) => i.productVariantId === b.id)!;

    check(!(await returnPart(d.id, [], null, who)).ok, "nothing entered is refused");
    check(!(await returnPart(d.id, [{ itemId: itemA.id, qty: 3 }], null, who)).ok, "more than the order holds is refused");
    check(!(await returnPart(d.id, [{ itemId: itemA.id, qty: 2 }, { itemId: itemB.id, qty: 1 }], null, who)).ok, "everything at once is sent to the Returned status instead");
    check((await qty(a.id)) === a.quantity - 2, "a refused return moves no stock");

    const r1 = await returnPart(d.id, [{ itemId: itemA.id, qty: 1 }], 45000, who);
    const o1 = await prisma.order.findUniqueOrThrow({ where: { id: d.id }, include: { items: true, changes: true } });
    check(r1.ok && (await qty(a.id)) === a.quantity - 1, "one piece goes back on the shelf");
    check(o1.items.find((i) => i.id === itemA.id)?.qty === 1 && o1.status === "CONFIRMED", "the order keeps the other piece and stays confirmed");
    check(o1.total === 45000 && o1.deliveryFee === 5000 && o1.subtotal === 40000, "the new amount is saved, still with 5,000 delivery");
    check(o1.changes.some((ch) => (ch.changes as { field: string }[]).some((l) => l.field === PART_RETURN)), "the return is written in the order's history");

    const r2 = await returnPart(d.id, [{ itemId: itemB.id, qty: 1 }], null, who);
    const o2 = await prisma.order.findUniqueOrThrow({ where: { id: d.id }, include: { items: true } });
    check(r2.ok && (await qty(b.id)) === b.quantity && o2.items.length === 1 && o2.total === 45000, "a second return works, drops the emptied line and leaves the price");

    await changeStatus(d.id, "RETURNED");
    check((await qty(a.id)) === a.quantity && (await qty(b.id)) === b.quantity, "returning the rest brings the shelf back to where it started, nothing twice");
    check(!(await returnPart(d.id, [{ itemId: itemA.id, qty: 1 }], null, who)).ok, "a closed order cannot return pieces again");
  } finally {
    await prisma.stockAdjustment.deleteMany({ where: { externalRef: { contains: d.id } } });
    await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
    await prisma.productVariant.update({ where: { id: a.id }, data: { quantity: a.quantity } });
    await prisma.productVariant.update({ where: { id: b.id }, data: { quantity: b.quantity } });
    await prisma.$disconnect();
  }
  console.log(failed ? `\nFAIL: ${failed}` : "\nPASS");
  process.exit(failed ? 1 : 0);
}
main();

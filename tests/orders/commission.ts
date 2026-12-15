// Checks the per-order commission on the LOCAL database.
// Run: npx tsx tests/orders/commission.ts
async function main() {
  const { prisma } = await import("@/lib/prisma"); // also loads .env
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) {
    console.error("Refusing to run: DATABASE_URL is not a local database.");
    process.exit(1);
  }
  const { draftFromMessage } = await import("@/lib/orders/intake");
  const { createDraft, confirmDraft, changeStatus } = await import("@/lib/orders/service");
  const { readUpdate } = await import("@/lib/orders/telegram");
  const { COMMISSION } = await import("@/lib/orders/commission");
  const { todayBaghdad } = await import("@/lib/money");

  let failed = 0;
  const check = (ok: boolean, what: string) => {
    console.log(ok ? "  ok  " : "  FAIL", what);
    if (!ok) failed += 1;
  };

  const CHAT = -1009990005;
  const key = `commission:${COMMISSION.name}:${todayBaghdad().slice(0, 7)}`;
  const wipe = async () => {
    await prisma.order.deleteMany({ where: { telegramChatId: BigInt(CHAT) } });
    await prisma.moneyRepayment.deleteMany({ where: { entry: { autoKey: key } } });
    await prisma.moneyEntry.deleteMany({ where: { autoKey: key } });
  };
  await wipe();

  const variant = await prisma.productVariant.findFirstOrThrow({ where: { product: { scheduled: false } }, orderBy: { quantity: "desc" }, include: { product: true } });
  const user = await prisma.user.findFirstOrThrow();
  // The test needs room for about 15 pieces: lend the shelf some, and take them back at the end.
  const realStock = variant.quantity;
  const stockBefore = realStock + 20;
  await prisma.productVariant.update({ where: { id: variant.id }, data: { quantity: stockBefore } });
  let nextId = 1;
  try {

  /** Post a channel message signed by `signature`, exactly as Telegram sends it, and confirm it. */
  const order = async (signature: string | undefined, confirm = true) => {
    const id = nextId++;
    const msg = readUpdate({
      update_id: id,
      channel_post: { message_id: id, chat: { id: CHAT }, author_signature: signature, text: `${variant.product.name}\n0771234${String(1000 + id)}\nبغداد المنصور قرب مول بابل\nالحساب الكلي 45,000 مع التوصيل` },
    })!;
    const d = draftFromMessage(msg.text, "TELEGRAM", { chatId: msg.chatId, messageId: msg.messageId, sender: msg.sender });
    const saved = await createDraft(d);
    if (confirm) {
      const r = await confirmDraft(saved.id, { phone: d.phone ?? "", governorate: "بغداد", area: "المنصور", address: "قرب مول بابل", type: "DEFAULT", price: 45000, items: [{ variantId: variant.id, qty: 1 }] }, user.id);
      if (!r.ok) throw new Error("confirm refused: " + r.error);
    }
    return saved.id;
  };
  const rows = () => prisma.moneyEntry.findMany({ where: { autoKey: key, deletedAt: null }, orderBy: { createdAt: "asc" }, include: { repayments: true } });

  const a = await order("YOUSEF", false);
  check((await rows()).length === 0, "a posted but unconfirmed order pays nothing");
  await prisma.order.delete({ where: { id: a } });

  const o1 = await order("YOUSEF");
  let r = await rows();
  check(r.length === 1 && r[0].amount === 1000 && r[0].paidBy === "يوسف" && r[0].direction === "OUT" && r[0].repaidAt === null, "his first confirmed order opens one row of 1,000 under يوسف");
  check(r[0]?.category === "مبلغ ردود" && !!r[0]?.note?.includes("1 طلب"), "the row says مبلغ ردود and 1 طلب");

  const o2 = await order("Yousif Ali");
  await order("يوسف");
  r = await rows();
  check(r.length === 1 && r[0].amount === 3000 && !!r[0].note?.includes("3 طلب"), "three orders make one row of 3,000 (other spellings of his name count)");

  await order("The jumping Hasan");
  await order(undefined);
  await order("حسين يوسف حسن");
  await order("Hussein Yousif");
  check((await rows())[0].amount === 3000, "orders from someone else, with no name, or from a person whose second name is Yousif, pay nothing");

  const again = await confirmDraft(o1, { phone: "07712341001", governorate: "بغداد", address: "x", type: "DEFAULT", price: 45000, items: [{ variantId: variant.id, qty: 1 }] }, user.id);
  check(!again.ok && (await rows())[0].amount === 3000, "confirming the same order twice does not pay twice");

  await changeStatus(o2, "CANCELLED");
  r = await rows();
  check(r[0].amount === 2000 && !!r[0].note?.includes("2 طلب"), "cancelling one takes its 1,000 off");
  await changeStatus(o2, "CANCELLED");
  check((await rows())[0].amount === 2000, "cancelling it again takes nothing more");
  await changeStatus(o1, "RETURNED");
  check((await rows())[0].amount === 1000, "a returned order comes off too");

  const many = await Promise.all([order("YOUSEF"), order("YOUSEF"), order("YOUSEF"), order("YOUSEF")]);
  r = await rows();
  check(r.length === 1 && r[0].amount === 5000, "four confirmed at the same moment still make one row, 5,000");

  // Paid at the end of the month: what was paid stays paid.
  await prisma.moneyRepayment.create({ data: { entryId: r[0].id, amount: 5000, date: new Date(`${todayBaghdad()}T00:00:00.000Z`) } });
  await prisma.moneyEntry.update({ where: { id: r[0].id }, data: { repaidAt: new Date(`${todayBaghdad()}T00:00:00.000Z`) } });
  await changeStatus(many[0], "CANCELLED");
  r = await rows();
  check(r.length === 1 && r[0].amount === 5000, "cancelling after he was paid changes nothing");
  await order("YOUSEF");
  r = await rows();
  check(r.length === 2 && r[1].amount === 1000 && r[1].repaidAt === null, "an order after the payment opens a new row");

  const last = await order("YOUSEF");
  await changeStatus(last, "CANCELLED");
  const only = await order("YOUSEF", false);
  await prisma.order.delete({ where: { id: only } });
  check((await rows()).filter((x) => !x.repaidAt)[0]?.amount === 1000, "the open row is back to 1,000");

  } finally {
  // Cancel what is still open so every piece goes back, then remove the test rows.
  for (const o of await prisma.order.findMany({ where: { telegramChatId: BigInt(CHAT), status: "CONFIRMED" }, select: { id: true } })) {
    await changeStatus(o.id, "CANCELLED");
  }
  await wipe();
  const stockAfter = (await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).quantity;
  check(stockAfter === stockBefore, "the shelf is back to where it started");
  await prisma.productVariant.update({ where: { id: variant.id }, data: { quantity: realStock } });
  }
  await prisma.$disconnect();
  console.log(failed ? `\nFAIL: ${failed}` : "\nPASS");
  process.exit(failed ? 1 : 0);
}
main();

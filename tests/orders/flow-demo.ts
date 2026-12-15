// Walks one order through the whole flow on the LOCAL database, with a
// stand-in for Telegram, and prints each step in plain words:
//   message -> draft (no stock) -> confirm (stock down) -> cancel (stock back)
// Nothing leaves this machine. Run: npx tsx tests/orders/flow-demo.ts
process.env.TELEGRAM_BOT_TOKEN = "test-token";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-secret";
process.env.TELEGRAM_CHAT_ID = "-1009990003";
process.env.TELEGRAM_API_BASE = "http://localhost:3998";

import { createServer } from "node:http";

async function main() {
  const { prisma } = await import("@/lib/prisma"); // also loads .env
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) {
    console.error("Refusing to run: DATABASE_URL is not a local database.");
    process.exit(1);
  }
  const { draftFromMessage } = await import("@/lib/orders/intake");
  const { createDraft, confirmDraft, changeStatus } = await import("@/lib/orders/service");
  const { REACTION, setReaction } = await import("@/lib/orders/telegram");

  const emojis: string[] = [];
  const mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      emojis.push(JSON.parse(body || "{}").reaction?.[0]?.emoji);
      res.setHeader("content-type", "application/json");
      res.end('{"ok":true}');
    });
  }).listen(3998);

  const failures: string[] = [];
  const check = (ok: boolean, what: string) => {
    console.log(ok ? "   ok  " : "   FAIL", what);
    if (!ok) failures.push(what);
  };

  const CHAT = BigInt(-1009990003);
  await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });

  // Any size that has pieces on the shelf.
  const variant = await prisma.productVariant.findFirst({
    where: { quantity: { gte: 3 } },
    include: { product: true },
    orderBy: { quantity: "desc" },
  });
  const user = await prisma.user.findFirst();
  if (!variant || !user) throw new Error("The local database has no stock or no user to test with.");
  const stock = async () => (await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).quantity;
  const before = await stock();
  console.log(`\nExample piece: ${variant.product.name} / ${variant.label}  (on the shelf: ${before})\n`);

  console.log("1. A message arrives in the Telegram channel");
  const text = `${variant.product.name} ${variant.label}\n07712345678\nبغداد المنصور قرب مول بابل\nالحساب الكلي 45,000 مع التوصيل`;
  const draft = draftFromMessage(text, "TELEGRAM", { chatId: CHAT, messageId: 1 });
  const saved = await createDraft(draft);
  await setReaction({ chatId: CHAT, messageId: 1 }, draft.issues.length ? REACTION.needsCheck : REACTION.received);
  let order = await prisma.order.findUniqueOrThrow({ where: { id: saved.id } });
  check(order.status === "DRAFT", `it is saved as draft #${order.number}`);
  check((await stock()) === before, `stock is untouched (${await stock()})`);
  check(emojis.at(-1) === "👀", `the message gets ${emojis.at(-1)}`);

  console.log("2. A person picks the product and size and presses Confirm");
  const res = await confirmDraft(
    saved.id,
    { phone: order.phone ?? "", governorate: order.governorate ?? "", area: order.area, address: order.address ?? "", type: "DEFAULT", price: order.total, items: [{ variantId: variant.id, qty: 2 }] },
    user.id,
  );
  if (!res.ok) throw new Error("confirm refused: " + res.error);
  await setReaction(res.telegram, REACTION.confirmed);
  order = await prisma.order.findUniqueOrThrow({ where: { id: saved.id } });
  check(order.status !== "DRAFT" && order.stockTaken, `the order is now ${order.status}`);
  check((await stock()) === before - 2, `2 pieces left the shelf (${before} -> ${await stock()})`);
  check(emojis.at(-1) === "👍", `the message changes to ${emojis.at(-1)}`);

  console.log("3. Confirming the same order a second time");
  const again = await confirmDraft(saved.id, { phone: order.phone ?? "", governorate: order.governorate ?? "", address: order.address ?? "", type: "DEFAULT", price: order.total, items: [{ variantId: variant.id, qty: 2 }] }, user.id);
  check(!again.ok && (await stock()) === before - 2, `is refused, stock is not taken twice (${await stock()})`);

  console.log("4. The order is cancelled");
  const cancel = await changeStatus(saved.id, "CANCELLED");
  if (!cancel.ok) throw new Error("cancel refused: " + cancel.error);
  await setReaction(cancel.telegram, REACTION.cancelled);
  check((await stock()) === before, `the 2 pieces are back (${await stock()})`);
  check(emojis.at(-1) === "👎", `the message changes to ${emojis.at(-1)}`);

  console.log("5. Cancelling again");
  await changeStatus(saved.id, "CANCELLED");
  check((await stock()) === before, `does not add stock twice (${await stock()})`);

  await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
  mock.close();
  await prisma.$disconnect();
  console.log(failures.length ? `\nFAIL: ${failures.length} step(s) wrong` : "\nPASS: the whole flow works");
  process.exit(failures.length ? 1 : 0);
}
main();

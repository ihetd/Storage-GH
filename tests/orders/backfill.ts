// Checks the "bring in one day's older messages" action against a stand-in
// Telegram, on the LOCAL database. Run: npx tsx tests/orders/backfill.ts
import http from "node:http";

async function main() {
  const CHAT = -1009990007;
  process.env.TELEGRAM_API_BASE = "http://127.0.0.1:3997";
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_WEBHOOK_SECRET = "test-secret";
  process.env.TELEGRAM_CHAT_ID = String(CHAT);
  const { prisma } = await import("@/lib/prisma");
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) {
    console.error("Refusing to run: DATABASE_URL is not a local database.");
    process.exit(1);
  }
  const { backfill, readd } = await import("@/lib/orders/backfill");
  const { confirmDraft } = await import("@/lib/orders/service");
  const { readUpdate } = await import("@/lib/orders/telegram");

  const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
  const order = (phone: string) => `هودي اسود L\n${phone}\nبغداد المنصور قرب مول بابل\nالحساب الكلي 45,000 مع التوصيل`;
  // The channel's history. 10 is the day before; 13 was deleted; 15 is chat; 17 is the next day.
  const history: Record<number, { text: string; date: number; author_signature?: string }> = {
    10: { text: order("07712340010"), date: at("2026-12-14T18:00:00Z") },
    11: { text: order("07712340011"), date: at("2026-12-14T21:30:00Z"), author_signature: "YOUSEF" }, // 00:30 on the 15th in Baghdad
    12: { text: order("07712340012"), date: at("2026-12-15T09:00:00Z") },
    14: { text: order("07712340014"), date: at("2026-12-15T12:00:00Z"), author_signature: "YOUSEF" },
    15: { text: "صباح الخير", date: at("2026-12-15T13:00:00Z") },
    16: { text: order("07712340016"), date: at("2026-12-15T15:00:00Z") },
    17: { text: order("07712340017"), date: at("2026-12-15T21:30:00Z") }, // 00:30 on the 16th
  };
  let copies = 0;
  let deleted = 0;
  const emoji: Record<number, string> = {};
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const b = body ? JSON.parse(body) : {};
      const method = req.url!.split("/").pop();
      let out: unknown = { ok: true, result: true };
      if (method === "getMe") out = { ok: true, result: { id: 5 } };
      if (method === "getChatMember") out = { ok: true, result: { status: "administrator", can_post_messages: true, can_delete_messages: true } };
      if (method === "forwardMessage") {
        const m = history[b.message_id];
        out = m
          ? { ok: true, result: { message_id: 1000 + ++copies, text: m.text, forward_origin: { type: "channel", date: m.date, author_signature: m.author_signature, chat: { id: CHAT } } } }
          : { ok: false, description: "message to forward not found" };
      }
      if (method === "deleteMessage") deleted += 1;
      if (method === "setMessageReaction") emoji[b.message_id] = b.reaction[0].emoji;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(out));
    });
  });
  await new Promise<void>((r) => server.listen(3997, r));

  let failed = 0;
  const check = (ok: boolean, what: string) => {
    console.log(ok ? "  ok  " : "  FAIL", what);
    if (!ok) failed += 1;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose test reading of the report
  const run = async (body: object): Promise<any> => backfill("test-token", String(CHAT), "2026-12-15", body as Record<string, unknown>);
  const orders = () => prisma.order.findMany({ where: { telegramChatId: BigInt(CHAT) }, orderBy: { telegramMessageId: "asc" } });
  await prisma.order.deleteMany({ where: { telegramChatId: BigInt(CHAT) } });

  try {
    // Message 16 is already on the site, as if the bot had caught it live.
    await prisma.order.create({ data: { telegramChatId: BigInt(CHAT), telegramMessageId: 16, status: "DRAFT", source: "TELEGRAM", customerName: "A", phone: "", governorate: "", address: "", subtotal: 0, deliveryFee: 0, total: 0 } });

    const dry = await run({ to: 17, dryRun: true });
    check((await orders()).length === 1, "a dry run saves nothing");
    check(dry.rows.filter((r: { result: string }) => r.result === "would be added").length === 3, "the dry run finds the three missing orders of that day");
    check(copies === deleted && copies > 0, "every copy the bot made was removed again");

    const res = await run({ to: 17, skip: [12] });
    const by = Object.fromEntries(res.rows.map((r: { id: number; result: string }) => [r.id, r.result]));
    const o = await orders();
    check(o.map((x) => x.telegramMessageId).join() === "11,14,16", "only that day's missing orders are added (12 was skipped on request)");
    check(by[17] === "after that day" && by[16] === "already on the site" && by[15] === "not an order" && by[13] === "no message" && by[12] === "skipped on request" && by[10] === "before that day", "each other message is left alone, with the reason");
    check(res.done === true, "it stops at the first message from before that day");
    const y = o.find((x) => x.telegramMessageId === 11)!;
    check(y.sender === "YOUSEF" && y.createdAt.toISOString() === "2026-12-14T21:30:00.000Z", "the poster and the original time are kept");
    check(y.phone === "07712340011" && y.total === 45000 && y.status === "DRAFT" && y.stockTaken === false, "it is a draft, read like any other, holding no stock");
    check(emoji[11] === "👀" && emoji[14] === "👀" && emoji[16] === undefined, "the added messages get the 'received' emoji");

    await run({ to: 17 });
    check((await orders()).length === 4, "running it again adds only what was skipped before, nothing twice");
    check(copies === deleted, "and again no copy is left behind");

    // Start a confirmed order over: stock back, old order gone, fresh draft in its place.
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { quantity: { gte: 2 }, product: { scheduled: false } } });
    const user = await prisma.user.findFirstOrThrow();
    const o14 = (await orders()).find((x) => x.telegramMessageId === 14)!;
    const conf = await confirmDraft(o14.id, { phone: "07712340014", governorate: "بغداد", area: "المنصور", address: "قرب مول بابل", type: "DEFAULT", price: 45000, items: [{ variantId: variant.id, qty: 2 }] }, user.id);
    const qty = async () => (await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).quantity;
    check(conf.ok && (await qty()) === variant.quantity - 2, "(a confirmed order holds 2 pieces)");
    const again = await readd("test-token", String(CHAT), 14);
    const n14 = (await orders()).find((x) => x.telegramMessageId === 14)!;
    check(again.result === "added again as a new draft" && n14.id !== o14.id && n14.status === "DRAFT" && n14.stockTaken === false, "re-adding a confirmed order leaves a fresh draft in its place");
    check((await qty()) === variant.quantity, "and its pieces are back on the shelf");
    check(n14.sender === "YOUSEF" && (await prisma.moneyEntry.count({ where: { autoKey: { startsWith: "commission:" }, deletedAt: null, createdAt: { gte: new Date(Date.now() - 60000) } } })) === 0, "and the commission it had earned is off again");
    const lost = await readd("test-token", String(CHAT), 16); // 16's message is still there
    check(lost.result === "added again as a new draft", "a plain draft can be re-added too");
    delete history[12];
    const o12 = (await orders()).find((x) => x.telegramMessageId === 12)!;
    const kept = await readd("test-token", String(CHAT), 12);
    check(/left as it is/.test(kept.result) && (await orders()).some((x) => x.id === o12.id), "when the message can no longer be read, the order is left untouched");
    check(copies === deleted, "and still no copy is left behind");

    check(readUpdate({ update_id: 1, channel_post: { message_id: 1001, chat: { id: CHAT }, text: order("07712340011"), forward_origin: { chat: { id: CHAT } } } }) === null, "the webhook ignores the bot's own copies");
    check(readUpdate({ update_id: 2, channel_post: { message_id: 50, chat: { id: CHAT }, text: order("07712340050"), forward_origin: { chat: { id: -100555 } } } }) !== null, "but still reads an order forwarded in from another chat");
  } finally {
    await prisma.order.deleteMany({ where: { telegramChatId: BigInt(CHAT) } });
    server.close();
    await prisma.$disconnect();
  }
  console.log(failed ? `\nFAIL: ${failed}` : "\nPASS");
  process.exit(failed ? 1 : 0);
}
main();

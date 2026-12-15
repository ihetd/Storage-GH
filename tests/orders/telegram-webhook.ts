// End-to-end check of the Telegram webhook against a running local server.
//
// Start the app with these test values, then run this file:
//   TELEGRAM_BOT_TOKEN=test-token TELEGRAM_WEBHOOK_SECRET=test-secret \
//   TELEGRAM_CHAT_ID=-1009990002 TELEGRAM_API_BASE=http://localhost:3999 \
//   npx next dev -p 3212
//   npx tsx tests/orders/telegram-webhook.ts
//
// A stand-in for Telegram's API listens on :3999 and records every emoji the
// bot tries to set, so nothing leaves this machine.

import { createServer } from "node:http";
import { prisma } from "@/lib/prisma";

const APP = process.env.APP_URL ?? "http://localhost:3212";
const CHAT = -1009990002;
const reactions: { message_id: number; emoji: string }[] = [];
const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(ok ? "  ok  " : "  FAIL", what);
  if (!ok) failures.push(what);
};

const mock = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const j = JSON.parse(body || "{}");
    reactions.push({ message_id: j.message_id, emoji: j.reaction?.[0]?.emoji });
    res.setHeader("content-type", "application/json");
    res.end('{"ok":true}');
  });
}).listen(3999);

const send = (update: unknown, secret = "test-secret") =>
  fetch(`${APP}/api/telegram/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret },
    body: JSON.stringify(update),
  });
const post = (id: number, text: string, chat = CHAT) => ({ update_id: id, channel_post: { message_id: id, chat: { id: chat }, text } });
const drafts = () => prisma.order.findMany({ where: { telegramChatId: BigInt(CHAT) }, orderBy: { telegramMessageId: "asc" } });
const lastEmoji = (id: number) => reactions.filter((r) => r.message_id === id).at(-1)?.emoji;

const ORDER = "هودي اسود L\n07712345678\nبغداد المنصور قرب مول بابل\nالسعر 45 الف";

async function main() {
  await prisma.order.deleteMany({ where: { telegramChatId: BigInt(CHAT) } });

  check((await send(post(1, ORDER), "wrong")).status === 403, "a call with the wrong secret is refused");
  check((await send(post(1, ORDER), "")).status === 403, "a call with no secret is refused");
  check((await drafts()).length === 0, "refused calls saved nothing");

  check((await send(post(2, ORDER, -555))).status === 200, "a message from another chat is accepted but ignored");
  check((await drafts()).length === 0, "the other chat's message saved nothing");

  await send(post(3, "صباح الخير شباب"));
  check((await drafts()).length === 0, "ordinary chat is not turned into an order");
  check(lastEmoji(3) === undefined, "ordinary chat gets no emoji");

  await send(post(4, ORDER));
  let d = await drafts();
  check(d.length === 1 && d[0].status === "DRAFT", "an order message becomes one draft");
  check(d[0]?.total === 45000 && d[0]?.phone === "07712345678" && d[0]?.governorate === "بغداد", "price, phone and province were read");
  check(d[0]?.stockTaken === false, "the draft holds no stock");
  check(lastEmoji(4) === "👀", "the message got the 'received' emoji");

  await Promise.all([send(post(4, ORDER)), send(post(4, ORDER)), send(post(4, ORDER))]);
  check((await drafts()).length === 1, "Telegram resending the same message makes no second order");

  await send(post(5, "هودي اسود L\n07712345678\nبغداد المنصور"));
  d = await drafts();
  check(d.length === 2 && d[1].issues.includes("price_missing"), "an order with no price is saved with a warning");
  check(lastEmoji(5) === "🤔", "that message got the 'needs a look' emoji");

  await send({ update_id: 6, edited_channel_post: { message_id: 5, chat: { id: CHAT }, text: "هودي اسود L\n07712345678\nبغداد المنصور\nالسعر 30 الف" } });
  d = await drafts();
  check(d.length === 2 && d[1].total === 30000, "editing the message updates its draft");
  check(lastEmoji(5) === "👀", "and its emoji changes to 'received'");

  check((await send("not json at all" as unknown)).status === 200, "a malformed update does not crash the webhook");
  check((await send({ update_id: 9, channel_post: { message_id: "x", chat: { id: CHAT }, text: ORDER } })).status === 200, "a broken message id is ignored");
  check((await drafts()).length === 2, "and saves nothing");

  await send({ update_id: 20, channel_post: { message_id: 20, chat: { id: CHAT }, author_signature: "YOUSEF", text: ORDER.replace("07712345678", "07712345670") } });
  const signed = await prisma.order.findFirst({ where: { telegramChatId: BigInt(CHAT), telegramMessageId: 20 } });
  check(signed?.sender === "YOUSEF", "the name of the person who posted is saved with the order");
  check(d[0].sender === null, "a message with no name saves none");
  await prisma.order.deleteMany({ where: { telegramChatId: BigInt(CHAT), telegramMessageId: 20 } });

  // A message edited AFTER a person confirmed its order: the order must stay
  // as it is, and the edit must be kept for a person to look at.
  await prisma.order.updateMany({ where: { telegramChatId: BigInt(CHAT), telegramMessageId: 4 }, data: { status: "CONFIRMED" } });
  const EDITED = ORDER.replace("07712345678", "07799999999");
  const edit = (id: number) => send({ update_id: id, edited_channel_post: { message_id: 4, chat: { id: CHAT }, text: EDITED } });
  const notes = async () =>
    prisma.orderChange.findMany({ where: { order: { telegramChatId: BigInt(CHAT), telegramMessageId: 4 } }, orderBy: { createdAt: "asc" } });
  await edit(10);
  d = await drafts();
  let n = await notes();
  check(d[0].phone === "07712345678" && d[0].status === "CONFIRMED", "an edit after confirming does not change the order");
  check(n.length === 1 && JSON.stringify(n[0].changes).includes("07799999999"), "the edited text is kept in the order's history");
  check(lastEmoji(4) === "🤔", "the message gets the 'needs a look' emoji");
  await Promise.all([edit(11), edit(12)]);
  n = await notes();
  check(n.length <= 2 && new Set(n.map((x) => JSON.stringify(x.changes))).size === 1, "the same edit delivered again adds nothing new");
  await send({ update_id: 13, edited_channel_post: { message_id: 4, chat: { id: CHAT }, text: ORDER + "  " } });
  check((await notes()).length === n.length + 1, "editing it back is recorded too");
  await prisma.order.updateMany({ where: { telegramChatId: BigInt(CHAT), telegramMessageId: 4 }, data: { status: "CANCELLED" } });
  const before = (await notes()).length;
  await edit(14);
  check((await notes()).length === before, "an edit to a cancelled order's message is ignored");

  await prisma.order.deleteMany({ where: { telegramChatId: BigInt(CHAT) } });
  console.log(failures.length ? `\nFAILED: ${failures.length}` : "\nPASS");
  process.exitCode = failures.length ? 1 : 0;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    mock.close();
    await prisma.$disconnect();
  });

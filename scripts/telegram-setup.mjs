#!/usr/bin/env node
// Connects the Telegram bot to the Orders page. Run once, and again whenever
// the site's address or the bot changes.
//
//   node scripts/telegram-setup.mjs find-chat
//       Lists the chats the bot has seen, to get the orders channel's id.
//       (Post any message in the channel first. Works only while no webhook
//       is set; run `remove` first if one is.)
//
//   node scripts/telegram-setup.mjs connect https://storage-gh.vercel.app
//       Points Telegram at the site and prints the three values to put in
//       Vercel's environment variables.
//
//   node scripts/telegram-setup.mjs status | remove
//
// The bot token is read from ~/gymhood-sync/telegram-bot-token.txt and is
// never printed. The webhook secret is created here and kept beside it.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const dir = join(homedir(), "gymhood-sync");
const tokenFile = join(dir, "telegram-bot-token.txt");
const secretFile = join(dir, "telegram-webhook-secret.txt");

if (!existsSync(tokenFile)) {
  console.error(`No bot token. Create a bot with @BotFather and save its token in:\n  ${tokenFile}`);
  process.exit(1);
}
const token = readFileSync(tokenFile, "utf8").trim();
if (!/^\d+:[\w-]{30,}$/.test(token)) {
  console.error("That file does not hold a bot token (it should look like 123456:ABC…).");
  process.exit(1);
}

async function api(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${method}: ${json.description ?? res.status}`);
  return json.result;
}

const [command, siteUrl] = process.argv.slice(2);

try {
  if (command === "find-chat") {
    const updates = await api("getUpdates", { allowed_updates: ["channel_post", "message"], limit: 50 });
    const chats = new Map();
    for (const u of updates) {
      const chat = (u.channel_post ?? u.message)?.chat;
      if (chat) chats.set(chat.id, `${chat.type}: ${chat.title ?? chat.username ?? ""}`);
    }
    if (chats.size === 0) console.log("The bot has seen no messages. Add it to the channel as an admin, post a message, then run this again.");
    for (const [id, label] of chats) console.log(`${id}   ${label}`);
  } else if (command === "connect") {
    if (!/^https:\/\/[\w.-]+$/.test(siteUrl ?? "")) throw new Error("Give the site address, e.g. https://storage-gh.vercel.app");
    const secret = existsSync(secretFile) ? readFileSync(secretFile, "utf8").trim() : randomBytes(32).toString("hex");
    writeFileSync(secretFile, `${secret}\n`, { mode: 0o600 });
    await api("setWebhook", {
      url: `${siteUrl}/api/telegram/webhook`,
      secret_token: secret,
      allowed_updates: ["channel_post", "edited_channel_post", "message", "edited_message"],
      drop_pending_updates: false,
    });
    const me = await api("getMe");
    console.log(`Connected @${me.username} to ${siteUrl}/api/telegram/webhook`);
    console.log("\nSet these three in Vercel (Project → Settings → Environment Variables → Production), then redeploy:");
    console.log(`  TELEGRAM_BOT_TOKEN       the contents of ${tokenFile}`);
    console.log(`  TELEGRAM_WEBHOOK_SECRET  the contents of ${secretFile}`);
    console.log("  TELEGRAM_CHAT_ID         the channel id from `find-chat`");
  } else if (command === "status") {
    const info = await api("getWebhookInfo");
    console.log(JSON.stringify({ url: info.url, pending: info.pending_update_count, lastError: info.last_error_message ?? null, allowed: info.allowed_updates }, null, 2));
  } else if (command === "remove") {
    await api("deleteWebhook", { drop_pending_updates: false });
    console.log("Webhook removed. Messages posted from now are kept by Telegram for 24 hours.");
  } else {
    console.log("Usage: node scripts/telegram-setup.mjs find-chat | connect <https://site> | status | remove");
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { backfill, call, readd } from "@/lib/orders/backfill";
import { parseDay } from "@/lib/orders/days";
import { REACTION, secretMatches } from "@/lib/orders/telegram";
import { aiEnabled, aiProvider, autoConfirmOn, fillAiPicks } from "@/lib/orders/ai-picks";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

// The backfill reads many messages in one call.
export const maxDuration = 60;

// POST /api/telegram/setup   { "action": "find-chat" | "connect" | "status" }
//
// Setting the bot up from the server instead of from someone's computer: the
// shop's own network often cannot reach Telegram, the server always can.
//
// The caller proves itself with the webhook secret in the x-setup-secret
// header (the same secret Telegram later echoes on every message). The bot
// token never leaves the server and is never part of an answer.
//
//   find-chat  lists the chats the bot has recently seen, to learn the id of
//              the orders channel (works only before the webhook is set)
//   connect    tells Telegram to send the channel's messages to this site
//   status     what Telegram currently has on file for the bot
//   backfill   { day, to?, limit?, skip?, dryRun? } bring in the order messages of
//              one day that were posted before the bot was listening

const HOOK_UPDATES = ["channel_post", "edited_channel_post", "message", "edited_message"];

type TgChat = { id?: number; title?: string; username?: string; type?: string };

export async function POST(req: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!token || !secret) return NextResponse.json({ error: "TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET are not set." }, { status: 503 });
  if (!secretMatches(req.headers.get("x-setup-secret"), secret)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let action = "";
  let input: Record<string, unknown> = {};
  try {
    input = (await req.json()) as Record<string, unknown>;
    action = String(input.action ?? "");
  } catch {
    // falls through to "unknown action"
  }
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || null;

  if (action === "find-chat") {
    const r = await call(token, "getUpdates", { allowed_updates: ["channel_post", "message", "my_chat_member"], limit: 100 });
    if (!r.ok) return NextResponse.json({ error: r.description ?? "Telegram refused." }, { status: 502 });
    const chats = new Map<number, { id: number; title: string; type: string }>();
    for (const u of (r.result as Record<string, { chat?: TgChat } | undefined>[]) ?? []) {
      const chat = (u.channel_post ?? u.message ?? u.my_chat_member)?.chat;
      if (chat && typeof chat.id === "number") {
        chats.set(chat.id, { id: chat.id, title: chat.title ?? chat.username ?? "(private chat)", type: chat.type ?? "" });
      }
    }
    return NextResponse.json({ chats: [...chats.values()] });
  }

  if (action === "connect") {
    if (!chatId || !/^-?\d+$/.test(chatId)) return NextResponse.json({ error: "TELEGRAM_CHAT_ID is not set." }, { status: 503 });
    const url = `${new URL(req.url).origin}/api/telegram/webhook`;
    const r = await call(token, "setWebhook", { url, secret_token: secret, allowed_updates: HOOK_UPDATES });
    if (!r.ok) return NextResponse.json({ error: r.description ?? "Telegram refused." }, { status: 502 });
    return NextResponse.json({ connected: url });
  }

  if (action === "status") {
    const [me, hook, chat] = await Promise.all([
      call(token, "getMe"),
      call(token, "getWebhookInfo"),
      chatId ? call(token, "getChat", { chat_id: chatId }) : Promise.resolve(null),
    ]);
    const info = (hook.result ?? {}) as { url?: string; pending_update_count?: number; last_error_message?: string; last_error_date?: number };
    return NextResponse.json({
      bot: (me.result as { username?: string } | undefined)?.username ?? null,
      webhook: info.url || null,
      waiting: info.pending_update_count ?? null,
      lastError: info.last_error_message ?? null,
      lastErrorAt: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
      // A channel can limit reactions to a short list; an emoji outside it is refused.
      refusedEmoji: missingReactions(chat?.ok ? chat.result : null),
      // Whether new drafts get their products pre-picked by the AI, and through which account.
      ai: aiProvider() ?? "off: set OPENROUTER_API_KEY (or ANTHROPIC_API_KEY)",
      aiConfirmsByItself: aiProvider() !== null && autoConfirmOn(),
      aiSecondAccount: aiProvider() === "openrouter" && !!process.env.ANTHROPIC_API_KEY?.trim(),
      chat: chat ? (chat.ok ? ((chat.result as TgChat).title ?? (chat.result as TgChat).type ?? "found") : `not reachable: ${chat.description}`) : "TELEGRAM_CHAT_ID is not set",
    });
  }

  // Let the AI read the drafts that have no reading yet (a few per call).
  if (action === "ai-fill") {
    if (!aiEnabled()) return NextResponse.json({ error: "OPENROUTER_API_KEY is not set." }, { status: 503 });
    const filled = await fillAiPicks({}, Math.min(Math.max(Number(input.limit) || 8, 1), 12));
    const left = await prisma.order.count({ where: { status: "DRAFT", aiPicks: { equals: Prisma.DbNull }, rawMessage: { not: null } } });
    if (filled) revalidatePath("/orders");
    return NextResponse.json({ filled, left });
  }

  if (action === "backfill") {
    if (!chatId || !/^-?\d+$/.test(chatId)) return NextResponse.json({ error: "TELEGRAM_CHAT_ID is not set." }, { status: 503 });
    const day = parseDay(typeof input.day === "string" ? input.day : null);
    if (!day) return NextResponse.json({ error: "Give the day as YYYY-MM-DD." }, { status: 400 });
    const result = await backfill(token, chatId, day, input);
    if (!result.dryRun) revalidatePath("/orders");
    return NextResponse.json(result);
  }

  // { ids: [message ids] } remove each message's order and bring it in again as a draft
  if (action === "readd") {
    if (!chatId || !/^-?\d+$/.test(chatId)) return NextResponse.json({ error: "TELEGRAM_CHAT_ID is not set." }, { status: 503 });
    const ids = (Array.isArray(input.ids) ? input.ids.map(Number) : []).filter((n) => Number.isInteger(n) && n > 0).slice(0, 10);
    const rows = [];
    for (const id of ids) rows.push(await readd(token, chatId, id));
    revalidatePath("/orders");
    revalidatePath("/");
    return NextResponse.json({ rows });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

/** Which of the bot's four emoji the chat does not allow. Empty when all are allowed. */
function missingReactions(chat: unknown): string[] {
  const allowed = (chat as { available_reactions?: { type?: string; emoji?: string }[] } | null)?.available_reactions;
  if (!Array.isArray(allowed)) return []; // no list means every emoji is allowed
  const set = new Set(allowed.map((r) => r.emoji));
  return Object.values(REACTION).filter((e) => !set.has(e));
}

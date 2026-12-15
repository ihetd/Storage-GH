import { NextResponse } from "next/server";
import { REACTION, secretMatches } from "@/lib/orders/telegram";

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

const API = () => process.env.TELEGRAM_API_BASE?.trim() || "https://api.telegram.org";
const HOOK_UPDATES = ["channel_post", "edited_channel_post", "message", "edited_message"];

type TgChat = { id?: number; title?: string; username?: string; type?: string };

async function call(token: string, method: string, body?: unknown): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  try {
    const res = await fetch(`${API()}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json()) as { ok?: boolean; result?: unknown; description?: string };
    return { ok: data.ok === true, result: data.result, description: data.description };
  } catch (e) {
    return { ok: false, description: e instanceof Error ? e.name : "request failed" };
  }
}

export async function POST(req: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!token || !secret) return NextResponse.json({ error: "TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET are not set." }, { status: 503 });
  if (!secretMatches(req.headers.get("x-setup-secret"), secret)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let action = "";
  try {
    action = String(((await req.json()) as { action?: unknown }).action ?? "");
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
      chat: chat ? (chat.ok ? ((chat.result as TgChat).title ?? (chat.result as TgChat).type ?? "found") : `not reachable: ${chat.description}`) : "TELEGRAM_CHAT_ID is not set",
    });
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

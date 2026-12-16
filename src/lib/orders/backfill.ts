import { prisma } from "@/lib/prisma";
import { dayRange } from "./days";
import { draftFromMessage, looksLikeOrder } from "./intake";
import { changeStatus, createDraft } from "./service";
import { REACTION, setReaction } from "./telegram";

const API = () => process.env.TELEGRAM_API_BASE?.trim() || "https://api.telegram.org";

/** One Bot API call. Never throws; the token is never part of the answer. */
export async function call(token: string, method: string, body?: unknown): Promise<{ ok: boolean; result?: unknown; description?: string }> {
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


// --- old messages ---------------------------------------------------------------
//
// A bot cannot read a channel's history. The one way to see an old message is
// to forward it: Telegram answers with the message's content. So each old
// message is forwarded silently inside the channel, read, and the copy is
// deleted straight away. The webhook ignores such copies.

type Forwarded = {
  message_id?: number;
  text?: string;
  caption?: string;
  forward_origin?: { date?: number; author_signature?: string };
};

export async function backfill(token: string, chatId: string, day: string, input: Record<string, unknown>) {
  const chat = BigInt(chatId);
  const dryRun = input.dryRun === true;
  const limit = Math.min(Math.max(Number(input.limit) || 40, 1), 60);
  const skip = new Set(Array.isArray(input.skip) ? input.skip.map(Number) : []);
  const { from, to } = dayRange(day);

  // The bot must be able to remove its own copies, or they would stay in the channel.
  const me = await call(token, "getMe");
  const rights = await call(token, "getChatMember", { chat_id: chatId, user_id: (me.result as { id?: number } | undefined)?.id });
  const r = (rights.result ?? {}) as { status?: string; can_post_messages?: boolean; can_delete_messages?: boolean };
  if (r.status !== "creator" && !(r.can_post_messages && r.can_delete_messages)) {
    return { dryRun: true, error: "The bot needs the 'Post messages' and 'Delete messages' admin rights in the channel for this." };
  }

  let id = Number(input.to);
  if (!Number.isInteger(id) || id < 1) {
    const newest = await prisma.order.aggregate({ where: { telegramChatId: chat }, _max: { telegramMessageId: true } });
    id = newest._max.telegramMessageId ?? 0;
  }
  const rows: { id: number; result: string; at?: string; sender?: string | null; number?: number }[] = [];
  let misses = 0;
  let done = false;
  for (let n = 0; id >= 1 && n < limit; id--, n++) {
    if (skip.has(id)) {
      rows.push({ id, result: "skipped on request" });
      continue;
    }
    const had = await prisma.order.findUnique({
      where: { telegramChatId_telegramMessageId: { telegramChatId: chat, telegramMessageId: id } },
      select: { number: true },
    });
    if (had) {
      misses = 0;
      rows.push({ id, result: "already on the site", number: had.number });
      continue;
    }
    const fwd = await call(token, "forwardMessage", { chat_id: chatId, from_chat_id: chatId, message_id: id, disable_notification: true });
    if (!fwd.ok) {
      // Deleted messages and service messages cannot be forwarded.
      rows.push({ id, result: "no message" });
      if (++misses >= 25) {
        done = true;
        break;
      }
      continue;
    }
    misses = 0;
    const m = fwd.result as Forwarded;
    const gone = await call(token, "deleteMessage", { chat_id: chatId, message_id: m.message_id });
    if (!gone.ok) return { dryRun, error: `Could not remove the bot's copy (message ${m.message_id}); stopped so no more are made.`, rows };

    const at = m.forward_origin?.date ? new Date(m.forward_origin.date * 1000) : null;
    if (!at) {
      rows.push({ id, result: "no date" });
      continue;
    }
    if (at < from) {
      rows.push({ id, result: "before that day", at: at.toISOString() });
      done = true;
      break;
    }
    if (at >= to) {
      rows.push({ id, result: "after that day", at: at.toISOString() });
      continue;
    }
    const sender = m.forward_origin?.author_signature?.trim().slice(0, 80) || null;
    const text = (m.text ?? m.caption ?? "").slice(0, 4000);
    const draft = draftFromMessage(text, "TELEGRAM", { chatId: chat, messageId: id, sender, postedAt: at });
    if (!text.trim() || !looksLikeOrder(draft)) {
      rows.push({ id, result: "not an order", at: at.toISOString(), sender });
      continue;
    }
    if (dryRun) {
      rows.push({ id, result: "would be added", at: at.toISOString(), sender });
      continue;
    }
    const saved = await createDraft(draft);
    if (saved.created) await setReaction({ chatId: chat, messageId: id }, draft.issues.length ? REACTION.needsCheck : REACTION.received);
    rows.push({ id, result: saved.created ? "added" : "already on the site", at: at.toISOString(), sender, number: saved.number });
  }
  // next: where to continue from, when the day is not finished yet.
  return { day, dryRun, done: done || id < 1, next: done || id < 1 ? null : id, rows };
}


// --- start one order over --------------------------------------------------------

/**
 * Remove the order made from a channel message and bring the message in again
 * as a fresh draft. A confirmed order is cancelled first, so its pieces go back
 * on the shelf (and any commission comes off) before it is removed.
 * The message is read BEFORE anything is removed: if Telegram cannot give it,
 * the order is left exactly as it was.
 */
export async function readd(token: string, chatId: string, messageId: number) {
  const chat = BigInt(chatId);
  const key = { telegramChatId_telegramMessageId: { telegramChatId: chat, telegramMessageId: messageId } };
  const old = await prisma.order.findUnique({ where: key, select: { id: true, number: true, status: true, stockTaken: true, stockReturned: true } });
  if (!old) return { id: messageId, result: "no order on the site for this message" };

  const fwd = await call(token, "forwardMessage", { chat_id: chatId, from_chat_id: chatId, message_id: messageId, disable_notification: true });
  if (!fwd.ok) return { id: messageId, result: "the message could not be read; the order was left as it is" };
  const m = fwd.result as Forwarded;
  const gone = await call(token, "deleteMessage", { chat_id: chatId, message_id: m.message_id });
  const text = (m.text ?? m.caption ?? "").slice(0, 4000);
  const at = m.forward_origin?.date ? new Date(m.forward_origin.date * 1000) : undefined;
  if (!text.trim()) return { id: messageId, result: "the message has no text; the order was left as it is" };

  if (old.stockTaken && !old.stockReturned) {
    const back = await changeStatus(old.id, "CANCELLED");
    if (!back.ok) return { id: messageId, result: `could not put the stock back (${back.error}); the order was left as it is` };
  }
  await prisma.order.delete({ where: { id: old.id } });

  const sender = m.forward_origin?.author_signature?.trim().slice(0, 80) || null;
  const draft = draftFromMessage(text, "TELEGRAM", { chatId: chat, messageId, sender, postedAt: at });
  const saved = await createDraft(draft);
  await setReaction({ chatId: chat, messageId }, draft.issues.length ? REACTION.needsCheck : REACTION.received);
  return { id: messageId, result: "added again as a new draft", was: `#${old.number} ${old.status}`, number: saved.number, copyRemoved: gone.ok };
}

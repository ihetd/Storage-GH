import { timingSafeEqual } from "node:crypto";

// The Telegram side: who we accept messages from, and the emoji we put on a
// message so the channel shows what happened to it.
//
//   TELEGRAM_BOT_TOKEN       the bot's token from @BotFather
//   TELEGRAM_WEBHOOK_SECRET  a random string, given to Telegram when the
//                            webhook is registered and sent back on every call
//   TELEGRAM_CHAT_ID         the one channel or group whose messages are orders
//
// With any of them missing the webhook answers 503 and nothing is read.
// TELEGRAM_API_BASE exists only so tests can point the bot at a stand-in server.

export type TelegramConfig = { token: string; secret: string; chatId: bigint };

export function telegramConfig(): TelegramConfig | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const chat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !secret || !chat || !/^-?\d+$/.test(chat)) return null;
  return { token, secret, chatId: BigInt(chat) };
}

/** Constant-time check of the secret Telegram echoes in its header. */
export function secretMatches(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** What each emoji on a channel message means. All are in Telegram's allowed reaction set. */
export const REACTION = {
  /** Read cleanly and waiting for a person to confirm. */
  received: "👀",
  /** Read, but something needs a person's eye (price, phone, product). */
  needsCheck: "🤔",
  /** Confirmed by a person; stock was taken. */
  confirmed: "👍",
  /** Cancelled. */
  cancelled: "👎",
} as const;

/**
 * Put one emoji on a message (replacing the bot's earlier one). Never throws:
 * a failed emoji must not undo or block the order it describes.
 */
export async function setReaction(
  ref: { chatId: bigint; messageId: number } | null,
  emoji: string,
): Promise<boolean> {
  const cfg = telegramConfig();
  if (!cfg || !ref) return false;
  try {
    const base = process.env.TELEGRAM_API_BASE?.trim() || "https://api.telegram.org";
    const res = await fetch(`${base}/bot${cfg.token}/setMessageReaction`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: ref.chatId.toString(),
        message_id: ref.messageId,
        reaction: [{ type: "emoji", emoji }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      // Telegram says why in "description" (e.g. REACTION_INVALID); it never holds the token.
      const why = await res.json().then((j: { description?: unknown }) => String(j.description ?? "").slice(0, 120), () => "");
      console.error("telegram setMessageReaction failed", res.status, why, emoji);
    }
    return res.ok;
  } catch (e) {
    console.error("telegram setMessageReaction error", e instanceof Error ? e.name : "unknown");
    return false;
  }
}

// --- reading an update --------------------------------------------------------

type TgMessage = {
  message_id?: unknown;
  chat?: { id?: unknown };
  text?: unknown;
  caption?: unknown;
  /** Channel posts: the admin's name, when the channel signs messages. */
  author_signature?: unknown;
  /** Group messages: the person who wrote it. */
  from?: { first_name?: unknown; last_name?: unknown; is_bot?: unknown };
  /** Set on a forwarded message: where it first appeared. */
  forward_origin?: { chat?: { id?: unknown } };
};

export type IncomingMessage = { chatId: bigint; messageId: number; text: string; edited: boolean; sender: string | null };

/** Pull the one message we care about out of a Telegram update, or null. */
export function readUpdate(update: unknown): IncomingMessage | null {
  if (!update || typeof update !== "object") return null;
  const u = update as Record<string, TgMessage | undefined>;
  const fresh = u.channel_post ?? u.message;
  const edited = u.edited_channel_post ?? u.edited_message;
  const m = fresh ?? edited;
  if (!m || typeof m !== "object") return null;
  const id = m.message_id;
  const chat = m.chat?.id;
  const text = typeof m.text === "string" ? m.text : typeof m.caption === "string" ? m.caption : "";
  if (typeof id !== "number" || !Number.isInteger(id)) return null;
  if (typeof chat !== "number" || !Number.isSafeInteger(chat)) return null;
  if (!text.trim()) return null;
  // A message of this chat forwarded into itself is a copy of one we already
  // have (the backfill makes such copies for a moment to read old messages).
  if (m.forward_origin?.chat?.id === chat) return null;
  const name =
    typeof m.author_signature === "string"
      ? m.author_signature
      : m.from && m.from.is_bot !== true
        ? [m.from.first_name, m.from.last_name].filter((x) => typeof x === "string").join(" ")
        : "";
  return { chatId: BigInt(chat), messageId: id, text: text.slice(0, 4000), edited: !fresh, sender: name.trim().slice(0, 80) || null };
}

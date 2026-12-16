import { NextResponse, after } from "next/server";
import { fillAiPicks } from "@/lib/orders/ai-picks";
import { revalidatePath } from "next/cache";
import { draftFromMessage, looksLikeOrder } from "@/lib/orders/intake";
import { createDraft, noteEditAfterConfirm, refreshDraftFromEdit } from "@/lib/orders/service";
import { REACTION, readUpdate, secretMatches, setReaction, telegramConfig } from "@/lib/orders/telegram";

// POST /api/telegram/webhook
// Telegram calls this for every message in the orders channel. A message that
// reads as an order becomes a DRAFT for a person to check; it is never
// confirmed here, and stock is never touched here.
//
// Always answers 200 once the caller is proven to be Telegram: any other
// answer makes Telegram resend the same message for hours.
/** Let the AI pre-pick the products of this message's draft, then show it. */
async function readWithAi(ref: { chatId: bigint; messageId: number }) {
  const filled = await fillAiPicks({ telegramChatId: ref.chatId, telegramMessageId: ref.messageId }, 1);
  if (filled) revalidatePath("/orders");
}

export async function POST(req: Request) {
  const cfg = telegramConfig();
  if (!cfg) return NextResponse.json({ error: "Telegram is not set up." }, { status: 503 });
  if (!secretMatches(req.headers.get("x-telegram-bot-api-secret-token"), cfg.secret)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let update: unknown;
  try {
    update = await req.json();
  } catch {
    return NextResponse.json({ ok: true });
  }

  const msg = readUpdate(update);
  // Only the one configured channel is read; the bot may be added elsewhere.
  if (!msg || msg.chatId !== cfg.chatId) return NextResponse.json({ ok: true });

  const draft = draftFromMessage(msg.text, "TELEGRAM", { chatId: msg.chatId, messageId: msg.messageId, sender: msg.sender });
  const ref = { chatId: msg.chatId, messageId: msg.messageId };

  try {
    if (msg.edited) {
      // An edit only matters while the order is still waiting for review.
      if (looksLikeOrder(draft) && (await refreshDraftFromEdit(draft))) {
        after(() => readWithAi(ref));
        await setReaction(ref, draft.issues.length ? REACTION.needsCheck : REACTION.received);
        revalidatePath("/orders");
        return NextResponse.json({ ok: true });
      }
      // Already confirmed: the order is left as it is, and a person is told.
      const flagged = await noteEditAfterConfirm(draft);
      if (flagged) {
        await setReaction(flagged, REACTION.needsCheck);
        revalidatePath("/orders");
      }
      return NextResponse.json({ ok: true });
    }

    // Ordinary chat in the channel (no phone, no price) is left alone.
    if (!looksLikeOrder(draft)) return NextResponse.json({ ok: true });

    const saved = await createDraft(draft);
    if (saved.created) {
      // After answering Telegram, so a slow AI reply never delays the emoji.
      after(() => readWithAi(ref));
      // The emoji is the proof, in the channel, that the message was taken.
      await setReaction(ref, draft.issues.length ? REACTION.needsCheck : REACTION.received);
      revalidatePath("/orders");
    }
  } catch (e) {
    // Let Telegram retry: the message is not saved yet, and saving is idempotent.
    console.error("telegram webhook failed", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ error: "try again" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

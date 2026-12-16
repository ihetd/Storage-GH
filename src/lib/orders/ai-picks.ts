import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { confirmDraft } from "./service";
import { REACTION, setReaction } from "./telegram";

// --- the AI reads a draft's products --------------------------------------------
//
// Staff write product names loosely ("هاف التنين احمر m"), and stock names
// differ only by a colour or one word. Matching words gets close; a language
// model gets the product and the size right far more often. So for each new
// draft the message is shown to Claude beside the list of what is in stock,
// and its answer is saved on the draft. The Orders page opens the draft with
// those products and sizes already chosen.
//
// It is only ever a suggestion: nothing is confirmed and no stock moves until
// a person presses Confirm. With no key set, or on any failure, the draft is
// simply left as it was and the page falls back to the word-matching chips.

// Claude Sonnet 5.5, chosen by the owner (2026-12-16). It is reached through
// whichever account has a key set: OpenRouter first (the owner's existing
// credit, OPENROUTER_API_KEY), otherwise Anthropic directly (ANTHROPIC_API_KEY).
const MODEL = "claude-sonnet-5-5";
const OPENROUTER_MODEL = "anthropic/claude-sonnet-5.5";

export type AiPick = {
  /** The product as the message wrote it. */
  asked: string;
  productId: string | null;
  variantId: string | null;
  /** The size the message gave, in the shop's spelling, when it gave one. */
  size: string | null;
  qty: number;
};

export type StockProduct = { id: string; name: string; variants: { id: string; label: string; quantity: number }[] };

const Answer = z.object({
  items: z.array(
    z.object({
      asked: z.string().describe("The product exactly as the message wrote it, without the size"),
      product: z.number().nullable().describe("Number of the matching stock product, or null when nothing in stock is clearly it"),
      size: z.string().nullable().describe("The size the message gave for this product, written as in the stock list (S, M, L, XL, XXL, ...), or null"),
      qty: z.number().describe("How many pieces; 1 unless the message says otherwise"),
    }),
  ),
});
type Answer = z.infer<typeof Answer>;

const INSTRUCTIONS = `You read order messages for an Iraqi sportswear shop and match each product to the shop's stock list.

The messages are written by staff in Iraqi Arabic, quickly and loosely. A message lists one or more products (usually one per line, each with a size), then the customer's height and weight, phone, address and the total price. Only the products matter to you.

For each product in the message, pick the one stock product it means:
- Spelling is loose: ه and ة are interchangeable, ال may be added or dropped, words may be reordered or shortened ("هاف التنين احمر" means "تشيرت تنين هاف احمر").
- The colour must match exactly. Never pick a different colour because the right one is not in the list.
- The garment type must match: هاف (short sleeve tee), بجامة (pyjama set), هودي (hoodie), كومبرشن (compression top), كيمونة, سويتر, and so on are different products.
- If two stock products fit equally well, or none clearly fits, answer null for the product. A wrong pick costs the shop a wrongly sent parcel; null just means a person chooses.
- Sizes: write the size as the stock list writes it. "2xl" is XXL, "3xl" is XXXL. If the message gives one size for several products, it applies to each. If it gives no size, answer null. Do not work a size out from height or weight.
- Give one entry per product line, in the message's order. If the same product appears twice, keep two entries.

The stock list has only products that are in stock right now, with the sizes that are available. If the message's size is not among a product's sizes, still give the product and the size the message asked for.`;

const SIZE = (s: string) => s.trim().toUpperCase().replace(/^(\d)XL$/, (_, n: string) => "X".repeat(Number(n)) + "L");

/** The list Claude chooses from: only what can be sent today. */
export function stockList(catalog: StockProduct[]): { text: string; byNumber: Map<number, StockProduct> } {
  const byNumber = new Map<number, StockProduct>();
  const rows: string[] = [];
  let n = 0;
  for (const p of catalog) {
    const sizes = p.variants.filter((v) => v.quantity > 0).map((v) => v.label);
    if (sizes.length === 0) continue;
    n += 1;
    byNumber.set(n, p);
    rows.push(`${n} | ${p.name} | ${sizes.join(", ")}`);
  }
  return { text: rows.join("\n"), byNumber };
}

/** Phone numbers have no part in choosing a product, so they are not sent. */
export function withoutPhones(message: string): string {
  // Nine digits or more, also when written in groups ("0770 123 4567", "0770-123-4567").
  return message.replace(/\+?[\d٠-٩](?:[ \t.\-]?[\d٠-٩]){8,}/g, "[phone]");
}

/** Turn Claude's answer into picks, trusting nothing that is not in the stock list. */
export function toPicks(answer: Answer, byNumber: Map<number, StockProduct>): AiPick[] {
  // The answer comes from outside, so nothing in it is trusted to be the
  // right type: anything odd becomes "not picked", never an error.
  const items = Array.isArray(answer?.items) ? answer.items : [];
  return items.slice(0, 20).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const product = typeof item.product === "number" ? byNumber.get(item.product) : undefined;
    const size = typeof item.size === "string" && item.size.trim() ? SIZE(item.size).slice(0, 12) : null;
    const variant = product && size ? product.variants.find((v) => SIZE(v.label) === size && v.quantity > 0) : undefined;
    const qty = Number.isInteger(item.qty) && item.qty > 0 && item.qty <= 50 ? item.qty : 1;
    return { asked: (typeof item.asked === "string" ? item.asked : "").trim().slice(0, 120), productId: product?.id ?? null, variantId: variant?.id ?? null, size, qty };
  });
}

type Ask = (stock: string, message: string) => Promise<Answer | null>;

/** One request to Claude. Returns null on a refusal, a cut-off answer or any error. */
const askClaude: Ask = async (stock, message) => {
  const client = new Anthropic({ timeout: 25_000, maxRetries: 1 });
  try {
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      // The instructions and the stock list are the same for every order until
      // stock changes, so they are cached and only the message is new.
      system: [
        { type: "text", text: INSTRUCTIONS },
        { type: "text", text: `Stock list (number | name | sizes in stock):\n${stock}`, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: `Order message:\n\n${message}` }],
      output_config: { effort: "low", format: zodOutputFormat(Answer) },
    });
    if (response.stop_reason !== "end_turn") return null;
    return response.parsed_output ?? null;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) console.error("ai picks: the Anthropic key was refused");
    else if (e instanceof Anthropic.RateLimitError) console.error("ai picks: rate limited");
    else if (e instanceof Anthropic.APIError) console.error("ai picks: api error", e.status);
    else console.error("ai picks failed", e instanceof Error ? e.name : "unknown");
    return null;
  }
};

const OUT_OF_CREDIT = [401, 402, 403];
class SpentError extends Error {}

/** The same question through OpenRouter. Returns null on any failure. */
const askOpenRouter: Ask = async (stock, message) => {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY!.trim()}`, "content-type": "application/json", "x-title": "Order reader" },
      body: JSON.stringify({
        model: OPENROUTER_MODEL,
        max_tokens: 8000,
        reasoning: { effort: "low" },
        messages: [
          {
            role: "system",
            content: [
              { type: "text", text: INSTRUCTIONS },
              { type: "text", text: `Stock list (number | name | sizes in stock):\n${stock}`, cache_control: { type: "ephemeral" } },
            ],
          },
          { role: "user", content: `Order message:\n\n${message}` },
        ],
        response_format: { type: "json_schema", json_schema: { name: "order_products", strict: true, schema: z.toJSONSchema(Answer) } },
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) {
      console.error("ai picks: OpenRouter answered", res.status);
      // Out of credit (402) or the key no longer works (401, 403): this account is finished.
      if (OUT_OF_CREDIT.includes(res.status)) throw new SpentError();
      return null;
    }
    const data = (await res.json()) as { choices?: { finish_reason?: string; message?: { content?: unknown } }[] };
    const choice = data.choices?.[0];
    const text = typeof choice?.message?.content === "string" ? choice.message.content : "";
    if (choice?.finish_reason !== "stop") return null;
    // Tolerate a code fence or a stray sentence around the JSON.
    const from = text.indexOf("{");
    const to = text.lastIndexOf("}");
    if (from < 0 || to <= from) return null;
    const parsed = Answer.safeParse(JSON.parse(text.slice(from, to + 1)));
    return parsed.success ? parsed.data : null;
  } catch (e) {
    if (e instanceof SpentError) throw e;
    console.error("ai picks failed", e instanceof Error ? e.name : "unknown");
    return null;
  }
};

/** Which account answers, or null when no key is set. */
export function aiProvider(): "openrouter" | "anthropic" | null {
  if (process.env.OPENROUTER_API_KEY?.trim()) return "openrouter";
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "anthropic";
  return null;
}
export const aiEnabled = () => aiProvider() !== null;

/**
 * OpenRouter's credit is used first. When it has run out, the same question
 * goes to the Anthropic account instead, if that key is set, so the owner does
 * not have to switch anything over by hand.
 */
export async function firstThenSecond(first: Ask, second: Ask | null, stock: string, message: string) {
  try {
    return await first(stock, message);
  } catch (e) {
    if (!(e instanceof SpentError)) throw e;
    return second ? second(stock, message) : null;
  }
}
export const spent = () => new SpentError();
const askAi: Ask = (stock, message) =>
  aiProvider() === "openrouter"
    ? firstThenSecond(askOpenRouter, process.env.ANTHROPIC_API_KEY?.trim() ? askClaude : null, stock, message)
    : askClaude(stock, message);

/** Read one message against the stock list. Pure but for the one request. */
export async function readProducts(message: string, catalog: StockProduct[], ask: Ask = askAi): Promise<AiPick[] | null> {
  const { text, byNumber } = stockList(catalog);
  if (!message.trim() || byNumber.size === 0) return null;
  const answer = await ask(text, withoutPhones(message).slice(0, 4000));
  if (!answer || answer.items.length === 0) return null;
  return toPicks(answer, byNumber);
}

// --- the AI confirms what it is sure of ----------------------------------------
//
// Optional, and switched off (see autoConfirmOn). When it is on and a reading
// is complete, the order is confirmed straight away, through the very same path a person's Confirm
// button takes: same checks, same stock movement, same commission. The order
// is marked so the page shows it as "Confirmed by AI" until someone looks.
//
// It holds back, leaving an ordinary draft for a person, when anything is
// open: a product or size it could not match, a warning from the message
// reader (price, phone, province), or another live order from the same phone
// in the last days, which is usually the same order posted twice.

const TWIN_DAYS = 3;

/**
 * Off unless AI_AUTO_CONFIRM=on. The owner keeps the Confirm button to himself
 * (2026-12-16: "the confirming key is still from me"): the AI fills the order
 * in, a person presses Confirm. The code below stays for the day he wants it.
 */
export const autoConfirmOn = () => process.env.AI_AUTO_CONFIRM?.trim().toLowerCase() === "on";

/** Confirm one draft from its saved reading. Returns the order number, or why it was left. */
export async function autoConfirm(orderId: string): Promise<{ ok: true; number: number } | { ok: false; why: string }> {
  const o = await prisma.order.findUnique({ where: { id: orderId } });
  if (!o || o.status !== "DRAFT") return { ok: false, why: "not waiting" };
  const picks = Array.isArray(o.aiPicks) ? (o.aiPicks as AiPick[]) : [];
  if (picks.length === 0 || picks.some((p) => !p.productId || !p.variantId)) return { ok: false, why: "a product or size is open" };
  if (o.issues.length > 0) return { ok: false, why: "the message has a warning" };
  const twin = await prisma.order.count({
    where: { id: { not: o.id }, phone: o.phone, status: { notIn: ["CANCELLED", "RETURNED"] }, createdAt: { gte: new Date(Date.now() - TWIN_DAYS * 86_400_000) } },
  });
  if (twin > 0) return { ok: false, why: "another order has the same phone" };
  // Stock movements are recorded against a person; the AI's go under the shop's admin.
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN", active: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!admin) return { ok: false, why: "no admin account" };

  const res = await confirmDraft(
    o.id,
    { phone: o.phone, phone2: o.phone2, governorate: o.governorate, area: o.area, address: o.address, note: o.note, type: o.type, price: o.total, items: picks.map((p) => ({ variantId: p.variantId!, qty: p.qty })) },
    admin.id,
  );
  if (!res.ok) return { ok: false, why: res.error };
  await prisma.order.update({ where: { id: o.id }, data: { aiConfirmed: true } });
  await setReaction(res.telegram, REACTION.confirmed);
  return { ok: true, number: res.number };
}

/**
 * Fill in the AI's reading for drafts that do not have one yet, and confirm
 * the ones it is sure of. Never throws; returns how many drafts were read.
 */
export async function fillAiPicks(where: Prisma.OrderWhereInput = {}, limit = 5, ask: Ask = askAi): Promise<number> {
  if (ask === askAi && !aiEnabled()) return 0;
  try {
    const drafts = await prisma.order.findMany({
      where: { ...where, status: "DRAFT", aiPicks: { equals: Prisma.DbNull }, rawMessage: { not: null } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, rawMessage: true },
    });
    if (drafts.length === 0) return 0;
    const catalog = await prisma.product.findMany({
      where: { scheduled: false, archived: false },
      orderBy: { name: "asc" },
      select: { id: true, name: true, variants: { orderBy: { sortOrder: "asc" }, select: { id: true, label: true, quantity: true } } },
    });
    let filled = 0;
    for (const d of drafts) {
      const picks = await readProducts(d.rawMessage ?? "", catalog, ask);
      if (!picks) continue;
      // Only while it is still waiting: a person may have confirmed it meanwhile.
      const res = await prisma.order.updateMany({ where: { id: d.id, status: "DRAFT" }, data: { aiPicks: picks } });
      filled += res.count;
      if (res.count && autoConfirmOn()) {
        const done = await autoConfirm(d.id).catch(() => ({ ok: false as const, why: "failed" }));
        if (!done.ok) console.log("ai picks: left for a person:", done.why);
      }
    }
    return filled;
  } catch (e) {
    console.error("ai picks: could not fill", e instanceof Error ? e.name : "unknown");
    return 0;
  }
}

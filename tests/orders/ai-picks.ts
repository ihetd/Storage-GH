// What the AI's answer is allowed to do to a draft. No request is sent: the
// answer is supplied by the test, so this costs nothing and needs no key.
import { prisma } from "@/lib/prisma";
import { draftFromMessage } from "@/lib/orders/intake";
import { changeStatus, createDraft } from "@/lib/orders/service";
import { autoConfirm, fillAiPicks, firstThenSecond, readProducts, spent, stockList, toPicks, withoutPhones, type AiPick, type StockProduct } from "@/lib/orders/ai-picks";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed += 1;
};

const stock: StockProduct[] = [
  { id: "p-red", name: "بجامة البوابة احمر", variants: [{ id: "r-l", label: "L", quantity: 2 }, { id: "r-xl", label: "XL", quantity: 0 }] },
  { id: "p-gone", name: "بجامة البوابة ابيض", variants: [{ id: "w-l", label: "L", quantity: 0 }] },
  { id: "p-hood", name: "هودي سحاب بنفسجي", variants: [{ id: "h-xxl", label: "XXL", quantity: 1 }] },
];
const CHAT = BigInt(-1009990010);

async function main() {
  const list = stockList(stock);
  check(list.text === "1 | بجامة البوابة احمر | L\n2 | هودي سحاب بنفسجي | XXL", "the list has only products and sizes that are in stock");
  check(withoutPhones("بغداد 07838028775 السعر 25000") === "بغداد [phone] السعر 25000", "phone numbers are not sent; the price stays");

  const picks = toPicks(
    { items: [
      { asked: "بجامه بوابه احمر", product: 1, size: "l", qty: 1 },
      { asked: "هودي سحاب بنفسجي", product: 2, size: "2xl", qty: 2 },
      { asked: "بجامه بوابه احمر", product: 1, size: "XL", qty: 1 },
      { asked: "شي غريب", product: null, size: "M", qty: 1 },
      { asked: "مخترع", product: 99, size: null, qty: 0 },
    ] },
    list.byNumber,
  );
  check(picks[0].productId === "p-red" && picks[0].variantId === "r-l", "a product and size in stock are both chosen");
  check(picks[1].variantId === "h-xxl" && picks[1].qty === 2, "2xl is XXL, and the quantity is kept");
  check(picks[2].productId === "p-red" && picks[2].variantId === null && picks[2].size === "XL", "a size that is sold out leaves the size open");
  check(picks[3].productId === null && picks[3].variantId === null, "an unsure product is left for a person");
  check(picks[4].productId === null && picks[4].qty === 1, "a number that is not in the list is ignored, and a bad quantity becomes 1");

  check((await readProducts("x", stock, async () => null)) === null, "a failed answer gives nothing");
  check((await readProducts("x", [stock[1]], async () => ({ items: [] }))) === null, "with nothing in stock the AI is not asked");
  let sent = "";
  await readProducts("طلب 07838028775", stock, async (_s, m) => ((sent = m), null));
  check(sent === "طلب [phone]", "the message goes out without the phone");

  const one = { items: [{ asked: "a", product: 1, size: null, qty: 1 }] };
  const broke = async () => { throw spent(); };
  let second = 0;
  const other = async () => ((second += 1), one);
  check((await firstThenSecond(broke, other, "", "")) === one && second === 1, "when the first account is out of credit the second one answers");
  check((await firstThenSecond(broke, null, "", "")) === null, "out of credit with no second account gives nothing");
  check((await firstThenSecond(async () => null, other, "", "")) === null && second === 1, "an ordinary failure does not spend on the second account");
  check((await firstThenSecond(async () => one, other, "", "")) === one && second === 1, "while the first account works the second is never used");

  // First the reading alone, with the AI kept to suggestions.
  process.env.AI_AUTO_CONFIRM = "off";
  await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
  const text = "بجامه بوابه احمر L\n07838028775\nبغداد كرادة\nالحساب الكلي 35,000";
  const d = await createDraft(draftFromMessage(text, "TELEGRAM", { chatId: CHAT, messageId: 1 }));
  let asked = 0;
  const fake = async () => ((asked += 1), { items: [{ asked: "بجامه بوابه احمر", product: 1, size: "L", qty: 1 }] });
  check((await fillAiPicks({ telegramChatId: CHAT }, 5, fake)) === 1, "a draft with no reading gets one");
  const saved = await prisma.order.findUniqueOrThrow({ where: { id: d.id } });
  const first = (saved.aiPicks as AiPick[] | null)?.[0];
  check(!!first && first.asked === "بجامه بوابه احمر" && first.size === "L" && saved.status === "DRAFT", "the reading is saved on the draft, which stays a draft");
  check((await fillAiPicks({ telegramChatId: CHAT }, 5, fake)) === 0 && asked === 1, "a draft that has a reading is not paid for twice");
  check((await fillAiPicks({ telegramChatId: CHAT })) === 0, "with no key set nothing is sent");
  await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });

  // Then the AI confirming by itself, on a real shelf of the test database.
  process.env.AI_AUTO_CONFIRM = "on";
  process.env.TELEGRAM_API_BASE = "http://127.0.0.1:9"; // emoji calls go nowhere
  const catalog = await prisma.product.findMany({
    where: { scheduled: false, archived: false },
    orderBy: { name: "asc" },
    select: { id: true, name: true, variants: { orderBy: { sortOrder: "asc" }, select: { id: true, label: true, quantity: true } } },
  });
  const real = stockList(catalog);
  const [num, prod] = [...real.byNumber].find(([, p]) => p.variants.some((v) => v.quantity >= 3))!;
  const size = prod.variants.find((v) => v.quantity >= 3)!;
  const sure = async () => ({ items: [{ asked: prod.name, product: num, size: size.label, qty: 1 }] });
  const unsure = async () => ({ items: [{ asked: "شي غريب", product: null, size: "M", qty: 1 }] });
  const order = (id: number, phone: string, body = "الحساب الكلي 35,000") =>
    createDraft(draftFromMessage(`${prod.name} ${size.label}\n${phone}\nبغداد كرادة\n${body}`, "TELEGRAM", { chatId: CHAT, messageId: id, sender: "tester" }));
  const shelf = async () => (await prisma.productVariant.findUniqueOrThrow({ where: { id: size.id } })).quantity;
  const made: string[] = [];
  try {
    const a = await order(11, "07700000111");
    made.push(a.id);
    await fillAiPicks({ id: a.id }, 1, sure);
    const done = await prisma.order.findUniqueOrThrow({ where: { id: a.id } });
    check(done.status === "CONFIRMED" && done.aiConfirmed && done.stockTaken, "a complete reading is confirmed by the AI and marked as such");
    check((await shelf()) === size.quantity - 1, "the piece left the shelf once");
    check(!(await autoConfirm(a.id)).ok && (await shelf()) === size.quantity - 1, "it cannot be confirmed a second time");

    const b = await order(12, "07700000111");
    made.push(b.id);
    await fillAiPicks({ id: b.id }, 1, sure);
    check((await prisma.order.findUniqueOrThrow({ where: { id: b.id } })).status === "DRAFT", "a second order from the same phone waits for a person");

    const c = await order(13, "07700000113");
    made.push(c.id);
    await fillAiPicks({ id: c.id }, 1, unsure);
    check((await prisma.order.findUniqueOrThrow({ where: { id: c.id } })).status === "DRAFT", "an unsure product waits for a person");

    const e = await order(14, "07700000114", "بدون سعر");
    made.push(e.id);
    await fillAiPicks({ id: e.id }, 1, sure);
    const left = await prisma.order.findUniqueOrThrow({ where: { id: e.id } });
    check(left.status === "DRAFT" && left.issues.length > 0, "a message with a warning (no price) waits for a person");
    check((await shelf()) === size.quantity - 1, "nothing else left the shelf");
  } finally {
    for (const id of made) await changeStatus(id, "CANCELLED").catch(() => null);
    const ids = (await prisma.order.findMany({ where: { telegramChatId: CHAT }, select: { id: true } })).map((o) => o.id);
    await prisma.stockAdjustment.deleteMany({ where: { externalRef: { in: ids.flatMap((i) => [i, `order:${i}`, `order-return:${i}`]) } } }).catch(() => null);
    await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
    await prisma.productVariant.update({ where: { id: size.id }, data: { quantity: size.quantity } });
  }
  await prisma.$disconnect();

  console.log(failed ? `\nFAIL: ${failed}` : "\nPASS");
  process.exit(failed ? 1 : 0);
}
main();

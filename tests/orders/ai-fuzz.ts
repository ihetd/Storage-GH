// 1,000 random AI answers, good and garbage, through the check that turns an
// answer into picks. Whatever the AI says, a pick may only name a product on
// the list and a size that is really in stock. No request is sent.
//
//   npx tsx tests/orders/ai-fuzz.ts [seed]

import { toPicks, withoutPhones, type StockProduct } from "@/lib/orders/ai-picks";

let seed = Number(process.argv[2] ?? 20261216);
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296), seed / 4294967296);
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

const SIZES = ["S", "M", "L", "XL", "XXL", "2XL", "3XL"];
const catalog: StockProduct[] = Array.from({ length: 40 }, (_, i) => ({
  id: `p${i}`,
  name: `منتج ${i}`,
  variants: SIZES.slice(0, int(1, 6)).map((label, k) => ({ id: `p${i}v${k}`, label, quantity: int(0, 4) })),
})) as StockProduct[];
const byNumber = new Map(catalog.map((p, i) => [i + 1, p]));
const variantOf = new Map(catalog.flatMap((p) => p.variants.map((v) => [v.id, { p, v }] as const)));

const failures: string[] = [];
const junk = () => pick<unknown>([null, -1, 0, 1.5, 9999, NaN, "", "  ", "xl", " 2xl ", "XXL", "٢", "DROP TABLE", "x".repeat(500), int(1, 40), pick(SIZES), pick(SIZES).toLowerCase()]);

for (let n = 0; n < 1000; n += 1) {
  const items = Array.from({ length: int(0, 30) }, () => ({
    asked: String(pick(["هاف تنانين", "بجامة", "", "y".repeat(400), "07701234567"])),
    product: pick([null, int(-3, 60), junk()]),
    size: pick([null, pick(SIZES), junk()]),
    qty: pick([1, 2, int(-5, 80), junk()]),
  }));
  let picks;
  try {
    picks = toPicks({ items } as never, byNumber);
  } catch (e) {
    failures.push(`answer ${n} threw: ${String(e).slice(0, 80)}`);
    continue;
  }
  if (picks.length > 20) failures.push(`answer ${n}: ${picks.length} picks`);
  for (const p of picks) {
    if (p.productId !== null && !catalog.some((c) => c.id === p.productId)) failures.push(`answer ${n}: product not on the list`);
    if (p.variantId !== null) {
      const hit = variantOf.get(p.variantId);
      if (!hit || hit.p.id !== p.productId) failures.push(`answer ${n}: size from another product`);
      else if (hit.v.quantity <= 0) failures.push(`answer ${n}: picked a size with no stock`);
    }
    if (!Number.isInteger(p.qty) || p.qty < 1 || p.qty > 50) failures.push(`answer ${n}: qty ${p.qty}`);
    if (p.asked.length > 120) failures.push(`answer ${n}: asked text too long`);
  }
}
// Phone numbers never leave for the AI, however they are written.
for (let n = 0; n < 1000; n += 1) {
  const digits = "07" + Array.from({ length: 9 }, () => int(0, 9)).join("");
  const shown = pick([digits, digits.replace(/^0/, "+964"), digits.replace(/^0/, "00964"), `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`, digits.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)])]);
  const out = withoutPhones(`هاف xl\n${shown}\nبغداد 25,000`);
  const left = out.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
  if (left.includes(digits.slice(3))) failures.push(`phone left in: "${shown}" -> "${out.replace(/\n/g, " | ")}"`);
}
for (const f of failures.slice(0, 12)) console.log("  FAIL", f);
console.log(failures.length ? `\nFAIL: ${failures.length}` : "PASS: 1,000 AI answers and 1,000 phone numbers checked");
process.exit(failures.length ? 1 : 0);

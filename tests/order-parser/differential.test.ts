// Differential test: the TypeScript port vs the ORIGINAL parser loaded from index.html.
//
//   npx tsx tests/order-parser/differential.test.ts
//
// Compares parseMessage(msg) with toLegacyRow(parseOrderMessage(msg)) on every field the
// original emits, over generated realistic messages plus deliberately mangled ones:
//   1. with the fixes switched off (legacyCompat) the two must be identical — port fidelity;
//   4. with the fixes on (what ships) every difference must be covered by the ALLOW list below.

import {
  parseOrderMessage, parseOrderMessageTraced, toLegacyRow, normalizeLocation, normalizePhoneField,
  type FixCode,
} from "../../src/lib/order-parser";
import { generateCases, mulberry32 } from "./gen";
import { loadLegacy } from "./legacy";

const legacy = loadLegacy();

// ---- message corpus ----
const messages: string[] = [];
for (const c of generateCases(1500, 20261215)) messages.push(c.message);

// mangled variants: shuffle / drop / duplicate lines and splice in tokens that steer the parser
// down its less-travelled branches (labels with no value, stray numbers, sizes, provinces…)
const JUNK = [
  "السعر", "المبلغ", "مع التوصيل", "توصيل مجاني", "25", "175", "80", "1450", "33 الف", "12,500",
  "XL", "قياس", "اكبر شي", "وسط", "طول", "وزن", "ط 170", "ق 75", "بغداد", "البصرة", "حي الجامعة",
  "شارع بغداد", "حي المثنى", "أمام", "قرب", "دار", "يفضل", "العصر", "استبدال", "تبديل", "exchange",
  "07701234567", "7654321077", "+964 770 000 1111", "0770123456", "077012345678", "يوسف", "Hasan",
  "baghdad", "erbil", "kut", "العنوان", "رقم", "-", "او", "يعني", "ليل", "خليل", "الحي", "منطقة",
  "٤٥ الف", "0", "5 الف", "999", "250", "100000", "12345678", "٧نيسان", "القادسية", "صلاح الدين",
];
{
  const rng = mulberry32(77);
  const pick = <T,>(a: T[]): T => a[Math.floor(rng() * a.length)];
  for (const c of generateCases(1500, 4242)) {
    let lines = c.message.split("\n");
    const ops = 1 + Math.floor(rng() * 3);
    for (let k = 0; k < ops; k++) {
      const r = rng();
      const i = Math.floor(rng() * lines.length);
      if (r < 0.2 && lines.length > 1) lines.splice(i, 1);
      else if (r < 0.4) lines.splice(i, 0, pick(JUNK));
      else if (r < 0.6) lines[i] = lines[i] + " " + pick(JUNK);
      else if (r < 0.75) lines[i] = pick(JUNK) + " " + lines[i];
      else if (r < 0.85) { const j = Math.floor(rng() * lines.length); [lines[i], lines[j]] = [lines[j], lines[i]]; }
      else if (r < 0.92) lines = [lines.join(" ")];
      else lines.splice(i, 0, lines[Math.floor(rng() * lines.length)]);
    }
    messages.push(lines.join("\n"));
  }
}
// hand-written edge cases
messages.push(
  "", "   ", "\n\n", "يوسف", "Hussein\n", "استبدال", "07701234567", "25", "بغداد",
  "تراكسوت\n07701234567\nبغداد الكرادة\n25",
  "تيشيرت XL\nطول 175 وزن 80\nالبصرة - الزبير - قرب الجامع\n0770 123 4567\n٣٣ الف مع التوصيل",
  "حسن\nهودي اسود\nاكبر شي\n00964 770 123 4567\nاربيل عينكاوا\nالحساب الكلي 45",
  "بجامة\r\nبغداد\r\n07701234567\r\n20 الف",
  "شورت\nنينوى الزهور\n7654321077\n15000",
);

// ---- 1. port fidelity ----
type Row = Record<string, string>;
const mismatches: { msg: string; field: string; legacy: unknown; port: unknown }[] = [];
for (const msg of messages) {
  const a = legacy.parseMessage(msg);
  const b = toLegacyRow(parseOrderMessage(msg, { legacyCompat: true })) as unknown as Row;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (a[k] !== b[k]) mismatches.push({ msg, field: k, legacy: a[k], port: b[k] });
  }
}

// ---- 2. the two small exported helpers ----
let helperMismatches = 0;
for (const v of ["07701234567", "+964 770 123 4567", "00964-770-1234567", "٠٧٧٠١٢٣٤٥٦٧", "7701234567", "0770123456", "", null, undefined, 7701234567, "abc"]) {
  if (legacy.normalizePhoneField(v) !== normalizePhoneField(v)) { helperMismatches++; console.log("normalizePhoneField mismatch:", v); }
}
for (const loc of [
  { province: "بابل", area: "الحله" }, { province: "نينوى", area: "الزهور" }, { province: "بغداد", area: "الكراده" },
  { province: "ذي قار", area: "الشطره" }, { province: "بابل الحلة", area: "xyz" }, { province: "مكان", area: "" }, { province: "", area: "زيونة" },
]) {
  const a = { ...loc }, b = { ...loc };
  legacy.normalizeLocation(a); normalizeLocation(b);
  if (a.province !== b.province || a.area !== b.area) { helperMismatches++; console.log("normalizeLocation mismatch:", loc, a, b); }
}

// ---- 3. learned area aliases (a global in the original, an option in the port) ----
let aliasMismatches = 0;
let aliasHits = 0;
{
  const aliases = { "كراده": { area: "الكرادة", province: "بغداد" }, "زعفرانيهه": { area: "الزعفرانية", province: "بغداد" }, "جبيلهه": { area: "جبيلة", province: "البصرة" } };
  legacy.setAreaAliases(aliases);
  const aliasMsgs = [
    "تيشيرت\nبغداد زعفرانيهه قرب الجامع\n07701234567\n25 الف",
    "تيشيرت\nزعفرانيهه\n07701234567\n25 الف",
    "تيشيرت\nقرب الجامع زعفرانيهه\n07701234567\n25 الف",
    "تيشيرت\nالبصرة جبيلهه شارع 5\n07701234567\n25 الف",
    "تيشيرت\nكربلاء جبيلهه شارع 5\n07701234567\n25 الف",
    ...messages.slice(0, 300),
  ];
  for (const msg of aliasMsgs) {
    const a = legacy.parseMessage(msg);
    const b = toLegacyRow(parseOrderMessage(msg, { areaAliases: aliases, legacyCompat: true })) as unknown as Row;
    if (a.area === "الزعفرانية" || a.area === "جبيلة") aliasHits++;
    for (const k of Object.keys(a)) if (a[k] !== b[k]) { aliasMismatches++; console.log("alias mismatch:", JSON.stringify(msg), k, a[k], b[k]); }
  }
  legacy.setAreaAliases({});
  if (aliasHits < 3) { aliasMismatches++; console.log("alias path was not exercised (hits: " + aliasHits + ")"); }
}

// ---- 4. the shipped behaviour (fixes on): every difference from the original must be explained ----
// ALLOW-LIST. Each entry is one deliberate correction in src/lib/order-parser/parse.ts (search
// for "FIX <code>"). A message may differ from the original ONLY in the fields listed for a fix
// that actually fired on it (parseOrderMessageTraced reports which did); anything else fails.
// a line whose location words are handled differently leaves different leftover text, and leftover
// text on a line that also carries a size word is what the delivery instruction is made of
const LOCATION = ["province", "area", "address", "delivery instruction"];
const ALLOW: Record<FixCode, { why: string; fields: string[] }> = {
  invisible_chars: {
    why: 'Emoji and bidi marks pasted from Telegram are removed first. The original kept them inside the product name and address ("قرب الجامع 📍"), and an emoji on a line stopped it being recognised as a bare number / whole-line area, so any field can shift.',
    fields: ["product name", "primary phone number", "secondary phone number", "price", ...LOCATION],
  },
  product_block: {
    why: 'The original always took line 1 as the product and swallowed size lines ("قياس 42" -> product "… + قياس"), labels ("المنتج"), dashed phones and currency lines into it; when the order did not start with the product, the first phone / province line was lost. Choosing different product lines sends those lines through normal parsing, so every parsed field can change.',
    fields: ["product name", "primary phone number", "secondary phone number", "price", ...LOCATION],
  },
  price_address_number: {
    why: '"دار 1450" is a house number. The original took it as the price (1,450) over a bare "47" price line.',
    fields: ["price", "address"],
  },
  price_single_digit: {
    why: '"السعر: 8" means 8,000. The original needed 2–3 digits after a price label and returned no price.',
    fields: ["price", "address"],
  },
  province_guard: {
    why: '"عمارة 7 شقة 3" switched the province to العمارة ميسان, and an area such as "معارض النجف" (in بابل) switched it to النجف, even after the real province was named. The first named province now stands; a later different one raises province_ambiguous.',
    fields: LOCATION,
  },
  area_choice: {
    why: 'The original let the LAST line that matched any area in any province win, so a detail line ("شارع 20 قرب المولدة", "قرب صيدلية الشفاء") replaced the real area. Now the first confident area in the named province wins; landmark matches are a flagged last resort.',
    fields: LOCATION,
  },
  measurement_pairing: {
    why: 'A height and weight on the same line now pair up before anything else, and ط/ق count as labels only as whole words. The original paired a bare price line with the height below it ("46" + "طول 167 وزن 107" -> weight 46) and then used the orphaned 107 as the price (107,000 instead of 46,000); it also read the ق of "قرب" as "weight".',
    fields: ["delivery instruction", "price", "address"],
  },
  line_cleanup: {
    why: 'Separators (، / |), the currency word, the exchange marker and a lone leftover number are no longer left in the address; a "دار 24" line after the phone is no longer dropped; "قياس 44" is no longer paired with a height as a 44 kg weight. The labels "المحافظة:" / "المنطقة:" are removed as labels — the original matched the word "المحافظة" itself as an area (there is an official area with that name), hence area/province here.',
    fields: ["address", "delivery instruction", "area", "province"],
  },
};

const fixCount: Record<string, number> = {};
const fieldCount: Record<string, number> = {};
const unexplained: { msg: string; field: string; legacy: unknown; port: unknown; fixes: string[] }[] = [];
let differing = 0;
for (const msg of messages) {
  const a = legacy.parseMessage(msg);
  const { order, fixes } = parseOrderMessageTraced(msg);
  const b = toLegacyRow(order) as unknown as Row;
  const diff = Object.keys(a).filter((k) => a[k] !== b[k]);
  if (!diff.length) continue;
  differing++;
  for (const f of fixes) fixCount[f] = (fixCount[f] || 0) + 1;
  const allowed = new Set(fixes.flatMap((f) => ALLOW[f].fields));
  for (const k of diff) {
    fieldCount[k] = (fieldCount[k] || 0) + 1;
    if (!allowed.has(k)) unexplained.push({ msg, field: k, legacy: a[k], port: b[k], fixes });
  }
}

// each allow-listed fix has a pinned example: the original's answer and the corrected one
const PINNED: { fix: FixCode; msg: string; field: string; original: string; now: string }[] = [
  { fix: "invisible_chars", msg: "تيشيرت 🔥\nبغداد زيونة قرب الجامع 📍\n07701234567\n25 الف", field: "address", original: "قرب الجامع 📍", now: "قرب الجامع" },
  { fix: "product_block", msg: "تيشيرت اسود\nقياس 42\nبغداد زيونة\n07701234567\n25 الف", field: "product name", original: "تيشيرت اسود + قياس", now: "تيشيرت اسود" },
  { fix: "product_block", msg: "07701234567\nبغداد زيونة\nتيشيرت اسود\n25 الف", field: "primary phone number", original: "", now: "9647701234567" },
  { fix: "price_address_number", msg: "تيشيرت\n07701234567\nبغداد زيونة دار 1450\n47", field: "price", original: "1450", now: "47000" },
  { fix: "price_single_digit", msg: "تيشيرت\nبغداد زيونة\n07701234567\nالسعر: 8", field: "price", original: "", now: "8000" },
  { fix: "province_guard", msg: "تيشيرت\nبغداد\nزيونة\nعمارة 7 شقة 3\n07701234567\n25 الف", field: "province", original: "العمارة ميسان", now: "بغداد" },
  { fix: "area_choice", msg: "تيشيرت\nبغداد\nزيونة\nشارع 20 قرب المولدة\n07701234567\n25 الف", field: "area", original: "شارع 20", now: "زيونة" },
  { fix: "measurement_pairing", msg: "تيشيرت\n46\nطول 167 وزن 107\nبغداد زيونة\n07701234567", field: "price", original: "107000", now: "46000" },
  { fix: "line_cleanup", msg: "تيشيرت\nبغداد، زيونة، قرب الجامع\n07701234567\n25 الف", field: "address", original: "، ، قرب الجامع", now: "قرب الجامع" },
];
let pinnedFailures = 0;
for (const p of PINNED) {
  const a = legacy.parseMessage(p.msg)[p.field];
  const t = parseOrderMessageTraced(p.msg);
  const b = (toLegacyRow(t.order) as unknown as Row)[p.field];
  if (a !== p.original || b !== p.now || !t.fixes.includes(p.fix)) {
    pinnedFailures++;
    console.log("PINNED example failed for %s (%s): original=%s (expected %s) now=%s (expected %s) fixes=%s", p.fix, p.field, JSON.stringify(a), JSON.stringify(p.original), JSON.stringify(b), JSON.stringify(p.now), t.fixes.join(","));
  }
}

// ---- report ----
const badMsgs = new Set(mismatches.map((m) => m.msg));
for (const m of mismatches.slice(0, 40)) {
  console.log("MISMATCH field=%s\n  message: %s\n  original: %s\n  port:     %s", m.field, JSON.stringify(m.msg), JSON.stringify(m.legacy), JSON.stringify(m.port));
}
for (const m of unexplained.slice(0, 25)) {
  console.log("UNEXPLAINED field=%s fixes=[%s]\n  message: %s\n  original: %s\n  now:      %s", m.field, m.fixes.join(","), JSON.stringify(m.msg), JSON.stringify(m.legacy), JSON.stringify(m.port));
}
console.log(`\n1. port fidelity (fixes off): ${messages.length} messages compared, ${badMsgs.size} with mismatches (${mismatches.length} field mismatches)`);
console.log(`2-3. helpers: ${helperMismatches} mismatches; learned-alias path: ${aliasMismatches} mismatches (${aliasHits} alias hits exercised)`);
console.log(`4. shipped behaviour (fixes on): ${differing} of ${messages.length} messages differ from the original; ${unexplained.length} field differences not covered by the allow-list; pinned examples failing: ${pinnedFailures}`);
console.log("   messages differing, by fix that fired:", JSON.stringify(fixCount));
console.log("   field differences:", JSON.stringify(fieldCount));
if (mismatches.length || helperMismatches || aliasMismatches || unexplained.length || pinnedFailures) { console.log("FAIL"); process.exit(1); }
console.log("PASS");

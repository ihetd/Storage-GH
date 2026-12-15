// Seeded generator of realistic Iraqi order messages with known ground truth.
// Shared by the differential test (only the message text is used) and the fuzz test.
//
// Every message is assembled from known ingredients (product, size, phone, province, area,
// address detail, price, notes), so the right answer for each field is known up front.

import { AREAS_BY_GOVERNORATE, GOVERNORATES } from "../../src/lib/order-parser/areas";

export type Rng = () => number;
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Truth {
  product: string; // products joined with " + "
  phone: string; // 9647XXXXXXXXX
  phone2: string;
  province: string;
  /** province was not written and the area name exists in several provinces */
  provinceAmbiguous: boolean;
  area: string;
  addressDetail: string;
  /** null = the message is genuinely ambiguous about the price: the parser must flag it */
  price: number | null;
  type: "DEFAULT" | "EXCHANGE";
  /** "" or the size as it must appear in the delivery note: XL, لارج, 42 … */
  sizeToken: string;
  heightWeight: [number, number] | null;
  /**
   * The issue codes a correct parser must raise for this message — and no others. Empty for a
   * clean, unambiguous order (the common case): any issue raised there is a false alarm.
   */
  expectedIssues: string[];
}
export interface Case {
  id: number;
  message: string;
  truth: Truth;
  /** which generator choices were made — used to group failures into classes */
  tags: string[];
}

const PRODUCTS = [
  "تراكسوت نايك اسود", "تيشيرت اديداس ابيض", "شورت رياضي رصاصي", "هودي اوفر سايز",
  "بجامة قطن", "حذاء رياضي نايك", "جاكيت شتوي", "طقم رياضي اندر ارمر", "بنطرون كارغو زيتوني",
  "قميص كتان", "سيت شورت وتيشيرت", "كمبريشن اسود", "فانيلة جم", "حزام رفع اثقال", "قفازات جم",
  "شيكر بروتين", "تيشيرت بومب كفر", "بنطلون جوكر", "ليكنز نسائي", "جوارب رياضية",
];
const SIZES = ["S", "M", "L", "XL", "XXL", "2XL", "3XL"];
const DETAILS = [
  "قرب جامع الرحمن", "مقابل مدرسة الامل", "خلف المستشفى", "زقاق 5 دار 12",
  "محلة 831 زقاق 22 دار 14", "قرب صيدلية الشفاء", "عمارة 7 شقة 3", "دار 1450",
  "شارع 20 قرب المولدة", "مجاور اسواق البركة", "فرع المطعم التركي", "قرب السيطرة",
  "بناية 12 الطابق 2", "دار 24", "",
];
const NOTES = [
  "يفضل الاتصال قبل التوصيل", "التوصيل بعد الظهر", "الرجاء الاتصال قبل الوصول", "مستعجل",
  "هدية لا تذكرون السعر", "التوصيل من 4 الى 8", "الزبون يرد واتساب فقط", "يرجى التغليف جيدا",
];
const EMOJI = ["📦", "📞", "📍", "💰", "🔥", "✅", "🙏", "⭐"];

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const toArabicDigits = (s: string) => s.replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);

// areas a person would realistically type: no slash-qualified entries, no placeholders
const USABLE_AREAS: Record<string, string[]> = {};
const AREA_PROVINCES = new Map<string, Set<string>>();
// the same name modulo the spelling drift a reader ignores (ال, ة/ه, ي/ى, alef forms): "الجمعية"
// in one province and "الجمعيه" in another are, to a human, one name in two provinces
const foldName = (a: string) => a.replace(/^ال/, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
for (const g of Object.keys(AREAS_BY_GOVERNORATE)) {
  USABLE_AREAS[g] = AREAS_BY_GOVERNORATE[g].filter(
    (a) => !/[\/()٠-٩]/.test(a) && a !== "غير محدد" && a.length >= 3,
  );
  for (const a of AREAS_BY_GOVERNORATE[g]) {
    const k = foldName(a);
    if (!AREA_PROVINCES.has(k)) AREA_PROVINCES.set(k, new Set());
    AREA_PROVINCES.get(k)!.add(g);
  }
}

export function generateCase(id: number, rng: Rng): Case {
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const chance = (p: number) => rng() < p;
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const tags: string[] = [];
  const digitsStyle = chance(0.25) ? "arabic" : "western";
  if (digitsStyle === "arabic") tags.push("digits:arabic");
  const D = (s: string) => (digitsStyle === "arabic" ? toArabicDigits(s) : s);

  // ---- province + area: every province gets equal coverage (id cycles through all 18) ----
  const gov = GOVERNORATES[id % GOVERNORATES.length];
  const area = pick(USABLE_AREAS[gov.ar]);
  if (area.includes(" ")) tags.push("area:multiword");
  const provStyle = chance(0.15) ? "omitted" : chance(0.6) ? "canonical" : chance(0.75) && gov.altAr.length ? "alt" : "english";
  tags.push("prov:" + provStyle);
  const provText =
    provStyle === "omitted" ? "" : provStyle === "canonical" ? gov.ar : provStyle === "alt" ? pick(gov.altAr) : pick(gov.en);
  let areaText = area;
  if (chance(0.25) && /ة$/.test(areaText)) { areaText = areaText.replace(/ة$/, "ه"); tags.push("area:ta-marbuta"); }
  if (chance(0.1) && !/^(حي|منطقة|ناحية|قضاء|شارع)/.test(areaText)) { areaText = "منطقة " + areaText; tags.push("area:prefixed"); }
  const detail = pick(DETAILS);
  if (/\d{4}/.test(detail)) tags.push("addr:4digit-number");

  // ---- product (+ size) ----
  const nProducts = chance(0.15) ? 2 : 1;
  const products: string[] = [];
  while (products.length < nProducts) { const p = pick(PRODUCTS); if (!products.includes(p)) products.push(p); }
  if (nProducts > 1) tags.push("product:multi");
  const sizeStyle = pick(["none", "none", "inline", "inline", "labeled-line", "arabic-word", "numeric"]);
  tags.push("size:" + sizeStyle);
  let sizeToken = sizeStyle === "inline" || sizeStyle === "labeled-line" ? pick(SIZES) : "";
  const productLines = products.map((p) => p);
  const sizeLines: string[] = [];
  if (sizeStyle === "inline") productLines[0] += (chance(0.3) ? " مقاس " : " ") + sizeToken;
  if (sizeStyle === "labeled-line") sizeLines.push(pick(["المقاس", "القياس", "قياس"]) + (chance(0.5) ? ": " : " ") + sizeToken);
  if (sizeStyle === "arabic-word") { sizeToken = pick(["لارج", "ميديم", "سمول"]); sizeLines.push("قياس " + sizeToken); }
  if (sizeStyle === "numeric") { sizeToken = String(int(38, 46)); sizeLines.push("قياس " + D(sizeToken)); }
  const productLabel = chance(0.12);
  if (productLabel) { productLines[0] = pick(["المنتج", "الطلب"]) + ": " + productLines[0]; tags.push("product:labeled"); }

  // ---- height / weight ----
  let heightWeight: [number, number] | null = null;
  const measLines: string[] = [];
  if (chance(0.3)) {
    const h = int(155, 198), w = int(48, 125);
    heightWeight = [h, w];
    const style = pick(["labels", "labels", "al-labels", "bare", "abbr", "two-lines", "reversed"]);
    tags.push("hw:" + style);
    const H = D(String(h)), W = D(String(w));
    if (style === "labels") measLines.push(`طول ${H} وزن ${W}`);
    else if (style === "al-labels") measLines.push(`الطول ${H} الوزن ${W}`);
    else if (style === "bare") measLines.push(`${H} ${W}`);
    else if (style === "abbr") measLines.push(`ط${H} ق${W}`);
    else if (style === "two-lines") measLines.push(`طول ${H}`, `وزن ${W}`);
    else measLines.push(`وزن ${W} طول ${H}`);
  }

  // ---- phones ----
  const mkPhone = () => "7" + pick(["70", "71", "72", "73", "74", "75", "76", "77", "78", "79", "50", "51", "80", "81", "82", "90"]) + String(int(0, 9999999)).padStart(7, "0");
  const fmtPhone = (n10: string) => {
    const style = pick(["plain", "plain", "spaced", "dashed", "plus", "plus-spaced", "00964", "no-zero"]);
    tags.push("phone:" + style);
    const a = n10.slice(0, 3), b = n10.slice(3, 6), c = n10.slice(6);
    switch (style) {
      case "plain": return D("0" + n10);
      case "spaced": return D(`0${a} ${b} ${c}`);
      case "dashed": return D(`0${a}-${b}-${c}`);
      case "plus": return D("+964" + n10);
      case "plus-spaced": return D(`+964 ${a} ${b} ${c}`);
      case "00964": return D("00964" + n10);
      default: return D(n10);
    }
  };
  const p1 = mkPhone();
  let p2 = "";
  const phoneLines: string[] = [];
  const phoneLabel = chance(0.35) ? pick(["رقم الهاتف", "الرقم", "رقم", "هاتف", "الموبايل", "تلفون"]) + (chance(0.6) ? ": " : " ") : "";
  if (phoneLabel) tags.push("phone:labeled");
  if (chance(0.2)) {
    do { p2 = mkPhone(); } while (p2 === p1);
    tags.push("phone:two");
    if (chance(0.5)) phoneLines.push(phoneLabel + fmtPhone(p1), fmtPhone(p2));
    else phoneLines.push(phoneLabel + fmtPhone(p1) + pick([" / ", " - ", " و ", "  "]) + fmtPhone(p2));
  } else {
    phoneLines.push(phoneLabel + fmtPhone(p1));
  }

  // ---- location ----
  const locLines: string[] = [];
  const locStyle = pick(["one-line-dash", "one-line-space", "one-line-comma", "separate-lines", "separate-lines", "labeled"]);
  tags.push("loc:" + locStyle);
  const detailText = D(detail);
  const locParts = [provText, areaText, detailText].filter(Boolean);
  if (locStyle === "one-line-dash") locLines.push(locParts.join(" - "));
  else if (locStyle === "one-line-space") locLines.push(locParts.join(" "));
  else if (locStyle === "one-line-comma") locLines.push(locParts.join("، "));
  else if (locStyle === "separate-lines") locLines.push(...locParts);
  else {
    if (provText && chance(0.5)) { locLines.push("المحافظة: " + provText); locLines.push("المنطقة: " + areaText); tags.push("loc:prov-area-labels"); if (detailText) locLines.push("العنوان: " + detailText); }
    else locLines.push("العنوان: " + locParts.join(pick([" - ", " ", " / "])));
  }

  // ---- price ----
  const thousands = chance(0.85) ? int(8, 150) : 0;
  const priceVal = thousands ? thousands * 1000 : int(32, 400) * 250; // some non-round-thousand prices
  let truthPrice: number | null = priceVal;
  const priceLines: string[] = [];
  const kStyles = ["alf", "alf", "alf-glued", "alf-hamza", "plain", "plain", "comma", "dot", "bare", "label-bare", "label-plain", "label-alf", "total-label", "with-delivery", "dinar", "split-delivery"];
  const nonKStyles = ["plain", "comma", "label-plain", "dinar"];
  let priceStyle = thousands ? pick(kStyles) : pick(nonKStyles);
  // a bare single digit on its own line ("9") is not a readable price for anyone: nobody can
  // tell it from a quantity. Such prices are written with "الف" or a label.
  if (priceStyle === "bare" && thousands < 10) priceStyle = "alf";
  tags.push("price:" + priceStyle);
  const K = D(String(thousands)), P = D(String(priceVal));
  const Pc = D(priceVal.toLocaleString("en-US"));
  switch (priceStyle) {
    case "alf": priceLines.push(`${K} الف`); break;
    case "alf-glued": priceLines.push(`${K}الف`); break;
    case "alf-hamza": priceLines.push(`${K} ألف`); break;
    case "plain": priceLines.push(P); break;
    case "comma": priceLines.push(Pc); break;
    case "dot": priceLines.push(Pc.replace(/,/g, ".")); break;
    case "bare": priceLines.push(K); break;
    case "label-bare": priceLines.push(`${pick(["السعر", "المبلغ", "الحساب الكلي"])}: ${K}`); break;
    case "label-plain": priceLines.push(`${pick(["السعر", "المبلغ", "المبلغ الكلي"])} ${P}`); break;
    case "label-alf": priceLines.push(`${pick(["السعر", "المبلغ", "السعر الكلي"])}: ${K} الف`); break;
    case "total-label": priceLines.push(`الحساب الكلي ${K} الف مع التوصيل`); break;
    case "with-delivery": priceLines.push(`${chance(0.5) ? K + " الف" : P} ${pick(["مع التوصيل", "شامل التوصيل"])}`); break;
    case "dinar": priceLines.push(`${P} ${pick(["دينار", "د.ع", "دينار عراقي"])}`); break;
    case "split-delivery":
      // item price and delivery fee written separately: the total is not stated, so no single
      // number in the message is safely "the price" — the parser must flag, not guess
      priceLines.push(`السعر ${K} الف + ${D("5")} توصيل`);
      truthPrice = null;
      break;
  }

  // ---- exchange marker ----
  let type: "DEFAULT" | "EXCHANGE" = "DEFAULT";
  let exchangeTop = false;
  const noteLines: string[] = [];
  if (chance(0.12)) {
    type = "EXCHANGE";
    const style = pick(["top", "inline", "note"]);
    tags.push("exchange:" + style);
    if (style === "top") exchangeTop = true;
    else if (style === "inline") productLines[0] += " استبدال";
    else noteLines.push("الطلب استبدال");
  }
  if (chance(0.3)) { const n = pick(NOTES); noteLines.push(D(n)); tags.push("note:" + n); }

  // ---- assemble: product block first (the common shape), or fully shuffled ----
  const productBlock = [...productLines, ...sizeLines, ...measLines];
  const blocks: string[][] = [phoneLines, locLines, priceLines];
  for (let i = blocks.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; }
  let ordered: string[][];
  if (chance(0.12)) {
    tags.push("order:product-not-first");
    const pos = int(1, blocks.length);
    ordered = [...blocks.slice(0, pos), productBlock, ...blocks.slice(pos)];
  } else {
    ordered = [productBlock, ...blocks];
  }
  ordered.push(noteLines);
  let out: string[] = [];
  if (exchangeTop) out.push("استبدال");
  for (const b of ordered) {
    if (!b.length) continue;
    if (out.length && chance(0.2)) { out.push(""); tags.push("blank-lines"); }
    out.push(...b);
  }
  if (chance(0.2)) {
    tags.push("emoji");
    out = out.map((l) => (l && chance(0.4) ? (chance(0.5) ? pick(EMOJI) + " " + l : l + " " + pick(EMOJI)) : l));
  }
  if (chance(0.1)) { out = out.map((l) => (chance(0.3) ? "  " + l + " " : l)); tags.push("extra-spaces"); }

  if (chance(0.06)) {
    // invisible direction marks, as Telegram / WhatsApp pastes carry them around numbers
    tags.push("bidi-marks");
    out = out.map((l) => (/\d|[٠-٩]/.test(l) ? "\u200F" + l.replace(/([0-9٠-٩+][0-9٠-٩ +-]*[0-9٠-٩])/, "\u202A$1\u202C") : l));
  }

  // No province written, and the name fits more than one province. Two ways:
  //  - the same official name exists in several provinces;
  //  - the text reads "<generic word> <name>" ("حي السكك"), where the whole phrase is an
  //    official area of one province and the bare name ("السكك") an official area of another.
  //    Customers put "حي"/"منطقة" in front of almost any name, so the text alone cannot say
  //    which is meant: the reader must ask a person instead of choosing a city silently.
  const provincesOf = (name: string) => AREA_PROVINCES.get(foldName(name)) ?? new Set<string>();
  const generic = areaText.match(/^(?:منطقة|المنطقة|حي|الحي|ناحية|قضاء|مدينة)\s+/);
  const whole = provincesOf(areaText);
  const bareElsewhere = !!generic && whole.size > 0 && [...provincesOf(areaText.slice(generic[0].length))].some((g) => !whole.has(g));
  const SURE = new Set(["المنطقة الخضراء"]); // confirmed by the owner as always Baghdad
  const provinceAmbiguous = provStyle === "omitted" && !SURE.has(area) && ((provincesOf(area).size || 0) > 1 || bareElsewhere);
  if (provinceAmbiguous) tags.push("prov:omitted-ambiguous-area");

  return {
    id,
    message: out.join("\n"),
    truth: {
      product: products.join(" + "),
      phone: "964" + p1,
      phone2: p2 ? "964" + p2 : "",
      province: gov.ar,
      provinceAmbiguous,
      area,
      addressDetail: detail,
      price: truthPrice,
      type,
      sizeToken,
      heightWeight,
      expectedIssues: [...(truthPrice === null ? ["price_ambiguous"] : []), ...(provinceAmbiguous ? ["province_ambiguous"] : [])],
    },
    tags,
  };
}

export function generateCases(n: number, seed: number): Case[] {
  const rng = mulberry32(seed);
  const cases: Case[] = [];
  for (let i = 0; i < n; i++) cases.push(generateCase(i, rng));
  return cases;
}

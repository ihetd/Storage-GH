// Regexes, word lists and small text helpers for the Iraqi order-message parser.
// Ported 1:1 from the Boxy bulk-order tool (index.html). Arabic word boundaries do not behave
// with \b, so boundaries are enforced with look-arounds on the Arabic letter range instead.

import { AREAS_BY_GOVERNORATE, GOVERNORATES } from "./areas";

// size-only vocabulary — the delivery note carries the size and nothing else, so
// weight/length/measurement words (وزن، طول، سم، كيلو، متر …) are deliberately excluded here
export const SIZE_NOTE_PATTERN =
  /اكبر\s*شي|أكبر\s*شي|اصغر\s*شي|أصغر\s*شي|اكبر\s*مقاس|أكبر\s*مقاس|اصغر\s*مقاس|أصغر\s*مقاس|الأكبر|الاكبر|الأصغر|الاصغر|قياس|مقاس|حجم|وسط\b|متوسط|ميديم|لارج|سمول|دبل\s*اكس|فري\s*سايز|\b(4XL|3XL|2XL|XXXL|XXL|XL|S|M|L)\b/i;
export const SIZE_TOKEN = /\b(4XL|3XL|2XL|XXXL|XXL|XL|S|M|L)\b/i;
// unambiguous size-descriptor phrases (e.g. "اكبر شي") — pulled out of a product line so they
// land in the delivery note instead of being read as product text
export const SIZE_DESCRIPTOR =
  /اكبر\s*شي|أكبر\s*شي|اصغر\s*شي|أصغر\s*شي|اكبر\s*مقاس|أكبر\s*مقاس|اصغر\s*مقاس|أصغر\s*مقاس|الأكبر|الاكبر|الأصغر|الاصغر|فري\s*سايز|دبل\s*اكس/i;
// measurement labels that may sit next to a number and pin down whether it is a height or a
// weight (they override the value ranges, so a boundary value like a 120 weight is caught)
export const H_LABEL = /^(?:طول|الطول|طولي|ط)$/;
export const W_LABEL = /^(?:وزن|الوزن|وزني|ق)$/;
export const MEAS_LABEL = "طول|الطول|طولي|وزن|الوزن|وزني|ط|ق";
export const ADDR_WORDS =
  /شارع|محلة|زقاق|قرب|مجاور|بناية|دار\b|جانب|مقابل|نزلة|تقاطع|جسر|فرع|عمارة|خلف|وره|امام|أمام/;
// address prepositions that must never be mistaken for an area — e.g. "أمام" (in front of)
// collides with the short area name "الإمام" once alef/hamza spellings are folded together
export const AREA_PREPOSITION = /^(?:أمام|امام|قرب|مقابل|جنب|جانب|خلف|وراء|وره|مجاور|بجانب|محاذي)$/;
export const CONTACT_NOTE_PATTERN = /يفضل|الرجاء|يرجى|رجاء/i;
// delivery-timing / scheduling notes. Recognised only so the text is consumed (not mistaken for
// an address). The bare time-of-day words are boundary-guarded so "ليل" does not match inside a
// name like "خليل" and drop the whole address line.
export const DELIVERY_NOTE_PATTERN =
  /التوصيل|التوقيت|الوقت|الساع[ةه]|من\s*\d{1,2}\s*(?:الى|إلى|ل|-|–|حتى)\s*\d{1,2}|بعد\s*الظهر|(?<![ء-ي])(?:صباح|مساء|الظهر|ظهر|العصر|ليل)(?![ء-ي])/i;
// an exchange/replacement order. Only unambiguous stems (never بدل alone, which appears inside
// products like بدلة "suit").
export const EXCHANGE_PATTERN = /استبدال|إستبدال|الاستبدال|تبديل|مبادلة|مبدل|exchange|replace/i;
// global variant used to remove the exchange marker from the product name
export const EXCHANGE_STRIP = /استبدال|إستبدال|الاستبدال|تبديل|مبادلة|مبدل|exchange|replace/gi;
export const PHONE_LABELS = /الرقم|رقم الهاتف|رقم الموبايل|الموبايل|رقم|تلفون|هاتف/g;
export const PRICE_LABELS =
  /الحساب الكلي|المبلغ الكلي|السعر الكلي|المبلغ|السعر|مع التوصيل|شامل التوصيل|بدون توصيل|توصيل مجاني|(?:ال)?توصيل|مجاني/g;
export const ADDRESS_LABELS = /العنوان|عنوان|ساكن/g;
export const HEIGHT_LABELS = /طولي|الطول|طول|height|ht/gi;
export const WEIGHT_LABELS = /وزني|الوزن|وزن|weight|wt|كغم|كيلوغرام|كيلو|kg/gi;
export const GENERIC_ADDRESS_FILLERS = new Set([
  "حي", "منطقة", "محلة", "الحي", "المنطقة", "المحلة", "في", "من", "الى", "إلى", "ب",
]);
export const FILLERS = new Set(["اي", "ايه", "يعني", "امم", "طيب", "زين", "اها", "او"]);

// staff sometimes open the message with their own name (they tag who took the order)
export const EMPLOYEES = ["Yousif", "Hasan", "Hussein"];
export const EMP_ALIASES: Record<string, string> = {
  "يوسف": "Yousif", "يوسيف": "Yousif", "حسن": "Hasan", "حسين": "Hussein",
};

const DIGIT_MAP: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};
/** Arabic-Indic ٠-٩ and Persian-keyboard ۰-۹ digits -> Western 0-9. */
export function normalizeDigits(str: string): string {
  return str.replace(/[٠-٩۰-۹]/g, (d) => DIGIT_MAP[d]);
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Matcher for an Arabic place name that tolerates the usual spelling drift: optional leading
 * "ال", ة/ه, ي/ى, alef/hamza variants, and a dropped trailing hamza. Requires no Arabic letter
 * directly before/after (blocks hits like "فضل" inside "يفضل").
 */
export function flexiblePattern(word: string): RegExp {
  const core = word.replace(/^ال/, "");
  let esc = escapeRegex(core);
  esc = esc.replace(/ة|ه/g, "[ةه]").replace(/ي|ى/g, "[يى]").replace(/[أإآا]/g, "[أإآا]");
  esc = esc.replace(/ء$/, "ء?");
  return new RegExp("(?<![\\u0621-\\u064A])(?:ال)?" + esc + "(?![\\u0621-\\u064A])");
}

export function stripFillers(str: string): string {
  return str.split(/\s+/).filter((w) => w && !FILLERS.has(w)).join(" ").trim();
}

// ---- pre-compiled matchers (thousands of areas: never rebuild a RegExp per parsed line) ----

export interface AreaMatcher { a: string; re: RegExp }
export const AREA_RE: Record<string, AreaMatcher[]> = {};
for (const g of Object.keys(AREAS_BY_GOVERNORATE)) {
  AREA_RE[g] = AREAS_BY_GOVERNORATE[g].map((a) => ({ a, re: flexiblePattern(a) }));
}

/** per governorate: one matcher per Arabic variant, canonical name first */
export const GOV_RE: { ar: string; variants: RegExp[] }[] = GOVERNORATES.map((g) => ({
  ar: g.ar,
  variants: [g.ar, ...(g.altAr || [])].map((v) => flexiblePattern(v)),
}));

const GOV_EN_RE: { ar: string; re: RegExp }[] = [];
for (const g of GOVERNORATES) {
  for (const alias of g.en || []) {
    GOV_EN_RE.push({ ar: g.ar, re: new RegExp("\\b" + escapeRegex(alias) + "\\b", "i") });
  }
}
export function matchEnglishGovernorate(text: string): { ar: string; re: RegExp } | null {
  for (const x of GOV_EN_RE) if (x.re.test(text)) return x;
  return null;
}

/** how many governorates list an area with exactly this official name */
const AREA_GOV_COUNT = new Map<string, number>();
for (const g of Object.keys(AREAS_BY_GOVERNORATE)) {
  for (const a of AREAS_BY_GOVERNORATE[g]) AREA_GOV_COUNT.set(a, (AREA_GOV_COUNT.get(a) || 0) + 1);
}
export function areaGovernorateCount(area: string): number {
  return AREA_GOV_COUNT.get(area) || 0;
}

/**
 * Used only to decide where the leading product-name block ends: true if the line looks like
 * address / governorate / area / price / height-weight content rather than another product.
 */
export function looksLikeAddressOrMeta(line: string): boolean {
  if (/طولي|الطول|طول|height|ht|وزني|الوزن|وزن|weight|wt|كغم|كيلوغرام|كيلو|kg/i.test(line)) return true;
  // "ط 162", "ط187 ق54" — طول/وزن written as ط/ق abbreviations
  if (/(?:^|\s)[طق]\s*\d{2,3}(?![٠-٩0-9])/.test(line)) return true;
  if (/(\d{1,3})\s*(الف|ألف)/.test(line)) return true;
  if (/الحساب الكلي|المبلغ الكلي|السعر الكلي|المبلغ|السعر|مع التوصيل|شامل التوصيل|بدون توصيل|التوصيل/.test(line)) return true;
  for (const gov of GOV_RE) {
    if (gov.variants.some((re) => re.test(line))) return true;
  }
  // an area ends the product block only if it is essentially the WHOLE line: a product name like
  // "بجامة اشباح بيضة" can contain a word that collides with one of the ~4,500 areas
  const t = line.trim();
  for (const g of Object.keys(AREA_RE)) {
    for (const x of AREA_RE[g]) {
      const m = t.match(x.re);
      if (m && m[0].trim().length >= t.length - 3) return true;
    }
  }
  return false;
}

/** Arabic letters only, leading "ال" dropped, alef/ya/ta-marbuta folded — the learned-alias key. */
export function normAlias(text: string): string {
  return String(text || "")
    .replace(/[^ء-ي]/g, "")
    .replace(/^ال/, "")
    .replace(/[أإآا]/g, "ا").replace(/[يى]/g, "ي").replace(/ة/g, "ه");
}

// =====================================================================================
// Additions over the original tool (used only by the fixes in parse.ts — see FIXES there)
// =====================================================================================

// emoji / pictographs and invisible direction marks that Telegram pastes carry. Built from a
// string so the \p{…} escape does not depend on the TypeScript compile target.
export const PICTOGRAPHS = new RegExp("[\\p{Extended_Pictographic}\\uFE0F\\u200D]", "gu");
export const BIDI_MARKS = /[‎‏‪-‮⁦-⁩؜]/g;

export const SIZE_TOKEN_G = new RegExp(SIZE_TOKEN.source, "gi");
export const SIZE_DESCRIPTOR_G = new RegExp(SIZE_DESCRIPTOR.source, "gi");
/** a line that is only a size ("قياس 42", "المقاس: XL", "XL", "قياس لارج", "اكبر شي") */
export function isSizeOnlyLine(line: string): boolean {
  if (!SIZE_NOTE_PATTERN.test(line)) return false;
  const rest = line
    .replace(SIZE_DESCRIPTOR_G, " ")
    .replace(/(?:ال)?(?:قياس|مقاس)|سايز|size|حجم/gi, " ")
    .replace(SIZE_TOKEN_G, " ")
    .replace(/لارج|ميديم|سمول|متوسط|وسط|دبل|اكس/g, " ")
    .replace(/[0-9]+/g, " ")
    .replace(/[\s\-_.،,\/|+*()#]+/g, "");
  return rest === "";
}
/** a size label anywhere on the line: its number is a clothing size, never a height/weight */
export const SIZE_LABEL_WORD = /قياس|مقاس|سايز|size/i;

export const PRODUCT_LABEL = /^(?:المنتج|المنتوج|الطلب|الطلبية|المادة|النوع|القطعة)(?=\s|$)\s*/;
export const NON_PRODUCT_LABEL =
  /(?:^|\s)(?:العنوان|عنوان|المحافظة|محافظة|المنطقة|رقم|الرقم|هاتف|الهاتف|موبايل|الموبايل|تلفون|السعر|المبلغ|الحساب)(?=\s|$)/;
// only as a label at the very start of the line ("شارع المحافظة" is a real area name)
// likewise "المنطقة:" / "المدينة:" in front of the area (the official names never start with them)
export const PROVINCE_LABEL = /^(?:المحافظة|محافظة|المنطقة|المدينة|القضاء|الناحية)(?=\s)/;
export const CURRENCY = /دينار|د\.ع|(?<![A-Za-z])IQD(?![A-Za-z])/i;
export const PRICE_SHAPED = /\d{4,}|\d{1,3}[,.]\d{3}|\d{1,3}\s*(?:الف|ألف)/;
export const ADDR_START =
  /^(?:قرب|مقابل|خلف|مجاور|جنب|بجانب|شارع|زقاق|محلة|عمارة|بناية|دار|شقة|عامود|حي|منطقة|ناحية|قضاء|قرية|مجمع)(?=\s|$)/;
export const ADDR_WORD_GUARDED =
  /(?<![ء-ي])(?:قرب|مقابل|خلف|مجاور|شارع|زقاق|محلة|عمارة|بناية|دار|شقة|عامود|فرع)(?![ء-ي])/;
export const HOUSE_WORD = /(?<![ء-ي])(?:ال)?دار(?![ء-ي])/;
// short order notes that are never a product name
export const NOTE_WORDS = /(?<![ء-ي])(?:مستعجل|عاجل|ضروري|هدية|واتساب|واتس|الزبون|التغليف)(?![ء-ي])/;
/** a height/weight line: a measurement label next to a number, or two bare 2–3 digit numbers */
export const MEASUREMENT_LINE =
  /(?:طول|الطول|طولي|وزن|الوزن|وزني)\s*\d|\d\s*(?:طول|وزن|كغم|كيلو|kg)|(?:^|\s)[طق]\s*\d{2,3}(?!\d)|^\d{2,3}[\s\/-]+\d{2,3}$/i;

// a number directly after one of these is a house / alley / building number, never a price
export const ADDRESS_NUMBER_BEFORE =
  /(?:^|\s)(?:دار|الدار|زقاق|محلة|شارع|عمارة|بناية|عامود|شقة|رقم|بلوك|قطاع|منزل|بيت|طابق|الطابق|فرع|ز|م|د)\s*$/;
// "عمارة 7", "دار 12": a building word followed by a number is an address detail, not the
// province العمارة nor an area called العمارة
export const BUILDING_WORD = /^(?:عمار[ةه]|دار|بناي[ةه]|شق[ةه]|محل[ةه]|زقاق|بيت|طابق|قطاع|بلوك)$/;
// a place name shortly after one of these is a landmark ("قرب صيدلية الشفاء"), not the area
export const LANDMARK_BEFORE =
  /(?:^|\s)(?:قرب|مقابل|خلف|مجاور|جنب|بجانب|وراء|وره|امام|أمام|قبل|بعد|صيدلي[ةه]|مدرس[ةه]|جامع|مسجد|حسيني[ةه]|مستشفى|مول|اسواق|مطعم|كافيه|محط[ةه]|مولد[ةه]|فرع|نزل[ةه])(?:\s+\S+){0,2}\s*$/;
// generic prefix typed in front of an area whose official name does not include it
export const AREA_PREFIX_BEFORE = /(?:^|\s)(?:منطقة|المنطقة|حي|الحي|ناحية|قضاء|مدينة)\s*$/;

/** governorate written in Latin letters at the very start of the line */
export function startsWithGovernorate(line: string): boolean {
  for (const gov of GOV_RE) {
    for (const re of gov.variants) { const m = re.exec(line); if (m && m.index === 0) return true; }
  }
  const en = matchEnglishGovernorate(line);
  if (en) { const m = en.re.exec(line); if (m && m.index === 0) return true; }
  return false;
}
/** the line is essentially just an area name (same rule the original uses to end the product block) */
export function isWholeLineArea(line: string): boolean {
  const t = line.trim();
  for (const g of Object.keys(AREA_RE)) {
    for (const x of AREA_RE[g]) {
      const m = t.match(x.re);
      if (m && m[0].trim().length >= t.length - 3) return true;
    }
  }
  return false;
}

/** official areas whose name contains a filler word as one of its words (e.g. "زين القوس") */
export const AREAS_WITH_FILLER_WORD: RegExp[] = [];
for (const g of Object.keys(AREA_RE)) {
  for (const x of AREA_RE[g]) {
    if (x.a.includes(" ") && x.a.split(" ").some((w) => FILLERS.has(w))) AREAS_WITH_FILLER_WORD.push(x.re);
  }
}

const foldForContain = (x: string) =>
  x.replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ء/g, "").replace(/\s+/g, " ").trim().replace(/^ال/, "");
const FOLDED_AREAS: { gov: string; re: RegExp; folded: string }[] = [];
for (const g of Object.keys(AREA_RE)) for (const x of AREA_RE[g]) FOLDED_AREAS.push({ gov: g, re: x.re, folded: foldForContain(x.a) });
const CONTAINING_CACHE = new Map<string, { gov: string; re: RegExp }[]>();
/** official areas (any province) whose name contains this text, spelling drift ignored. Cached. */
export function areasContaining(text: string): { gov: string; re: RegExp }[] {
  const key = foldForContain(text);
  let hit = CONTAINING_CACHE.get(key);
  if (!hit) {
    hit = key ? FOLDED_AREAS.filter((a) => a.folded.includes(key)) : [];
    if (CONTAINING_CACHE.size < 500) CONTAINING_CACHE.set(key, hit);
  }
  return hit;
}

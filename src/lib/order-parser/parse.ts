// Iraqi-Arabic order-message parser.
//
// Staff paste a Telegram message (product, size, phone, province/area/address, price, notes)
// and get a structured order back. Ported from the Boxy bulk-order tool (index.html,
// parseMessage). Pure string work: no DOM, no Node APIs — safe in server code and the browser.

import { AREAS_BY_GOVERNORATE, GOVERNORATES } from "./areas";
import {
  ADDRESS_LABELS, ADDR_WORDS, AREA_PREPOSITION, AREA_RE, CONTACT_NOTE_PATTERN,
  DELIVERY_NOTE_PATTERN, EMPLOYEES, EMP_ALIASES, EXCHANGE_PATTERN, EXCHANGE_STRIP,
  GENERIC_ADDRESS_FILLERS, GOV_RE, HEIGHT_LABELS, H_LABEL, MEAS_LABEL, PHONE_LABELS,
  PRICE_LABELS, SIZE_DESCRIPTOR, SIZE_NOTE_PATTERN, SIZE_TOKEN, WEIGHT_LABELS, W_LABEL,
  areaGovernorateCount, looksLikeAddressOrMeta, matchEnglishGovernorate, normAlias,
  normalizeDigits, stripFillers,
  ADDRESS_NUMBER_BEFORE, ADDR_START, ADDR_WORD_GUARDED, AREA_PREFIX_BEFORE, BIDI_MARKS, BUILDING_WORD,
  CURRENCY, HOUSE_WORD, LANDMARK_BEFORE, NOTE_WORDS, MEASUREMENT_LINE, NON_PRODUCT_LABEL, PICTOGRAPHS, PRICE_SHAPED,
  AREAS_WITH_FILLER_WORD, areasContaining, PRODUCT_LABEL, PROVINCE_LABEL, SIZE_LABEL_WORD, isSizeOnlyLine, isWholeLineArea, startsWithGovernorate,
} from "./patterns";

export type OrderType = "DEFAULT" | "EXCHANGE" | "RETURN";

/** Things a human must check before the order is trusted. */
export type IssueCode =
  | "price_missing"
  | "price_ambiguous" // more than one plausible price candidate, with different values
  | "price_too_low" // < 1000 on a DEFAULT order
  | "phone_missing"
  | "phone_invalid" // digits that look like a phone number but are not a valid Iraqi mobile
  | "province_missing"
  | "province_ambiguous" // province guessed from an area name that exists in several provinces
  | "area_missing"
  | "area_unverified" // area taken from a "حي …" phrase that is not in the official area list
  | "product_missing";

/** A learned spelling of a KNOWN area: normalised token -> official area + province. */
export type AreaAliases = Record<string, { area: string; province: string }>;

export interface ParseOptions {
  /** learned area spellings (optional; default none) */
  areaAliases?: AreaAliases;
  /**
   * Reproduce the original tool bug-for-bug: every behaviour fix is switched off, so
   * toLegacyRow() of the result equals the original parseMessage() output exactly. Issue codes
   * are still computed. Exists for the differential test and before/after measurements.
   */
  legacyCompat?: boolean;
}

export interface ParsedOrder {
  /** the delivery sheet's placeholder client name (always "A", as in the original tool) */
  clientName: string;
  /** primary phone, `9647XXXXXXXXX`, or "" */
  phone: string;
  /** second distinct phone, same format, or "" */
  phone2: string;
  /** official province name, or "" */
  province: string;
  /** official area name (or an unverified "حي …" phrase — see `area_unverified`), or "" */
  area: string;
  address: string;
  /** size-only delivery instruction (size tokens, height/weight pairs) */
  deliveryNote: string;
  productText: string;
  /** Iraqi dinars, or null when no price was found */
  price: number | null;
  /** every distinct price-like value seen in the message, chosen one first */
  priceCandidates: number[];
  type: OrderType;
  /** staff member named on the first line of the message, if any */
  employee: string | null;
  issues: IssueCode[];
}

interface LegacyRow {
  "client name": string;
  "primary phone number": string;
  "secondary phone number": string;
  province: string;
  area: string;
  address: string;
  "delivery instruction": string;
  "merchant order id": string;
  "product name": string;
  price: string;
  "package size": string;
  "is fragile": string;
  "temperature control": string;
  "payment on delivery": string;
  "shipment fee by customer": string;
  type: string;
  fee_customer_payable: string;
  id_check: string;
  qlue_link_verification: string;
  employee: string;
}
export type LegacyOrderRow = LegacyRow;

/**
 * Corrections over the original tool. Each one is a deliberate difference from the original
 * parseMessage(); `legacyCompat` switches all of them off. The differential test keeps an
 * allow-list keyed by these codes.
 */
export type FixCode =
  | "invisible_chars" // emoji and bidi marks are removed before parsing
  | "product_block" // which lines are the product (labels, size lines, product not on line 1)
  | "price_address_number" // "دار 1450" is a house number, not a price candidate
  | "price_single_digit" // "السعر: 8" is 8,000 — the original needed two digits
  | "province_guard" // a province name that is really a building / area / landmark word
  | "area_choice" // which area wins when several lines mention one
  | "measurement_pairing" // which two numbers form the height/weight pair
  | "line_cleanup"; // separators, labels and markers left over in address / note text

interface PriceCand { val: number; str: string; idx: number; labeled: boolean }
interface LineWork { work: string; provFound: string | null; areaFound: string | null; hadPhone: boolean }
interface MeasCand { val: number; cat: "H" | "W"; idx: number; str: string }
interface AreaCand { area: string; gov: string; index: number; text: string; weak: boolean; exact: number }

const EXCHANGE_REST = /(?:الطلب\s+)?(?:استبدال|إستبدال|الاستبدال|تبديل|مبادلة|مبدل|exchange|replace)/gi;
const PHONE_RE_SRC = "(?:(?:\\+|00)?964[\\s-]*)?0?7(?:[\\s-]?\\d){9}";

// a real area beats a landmark; then the leftmost (the area is written before the street
// details); then the longest ("مجمع السكني الرحمة" over "المجمع السكني"); then the official
// name spelled exactly as typed ("نصر" over "النصر" — both are separate areas of ذي قار)
const betterArea = (a: AreaCand, b: AreaCand): boolean =>
  a.weak !== b.weak ? !a.weak
  : a.index !== b.index ? a.index < b.index
  : a.text.length !== b.text.length ? a.text.length > b.text.length
  : a.exact > b.exact;
/** equally good matches in two provinces = the text does not say which province */
const sameRank = (a: AreaCand, b: AreaCand): boolean => a.weak === b.weak && a.index === b.index && a.text.length === b.text.length;

// Names the owner confirmed as certain even though part of the name is an area elsewhere.
// "المنطقة الخضراء" is Baghdad's, never Kirkuk's "الخضراء" (confirmed 2026-12-15).
const SURE_AREAS = new Set(["المنطقة الخضراء"]);

const ALL_GOVS = Object.keys(AREA_RE);
const startsWithArea = (t: string): boolean =>
  ALL_GOVS.some((g) => AREA_RE[g].some((x) => { const m = x.re.exec(t); return !!m && m.index === 0 && !AREA_PREPOSITION.test(m[0].trim()); }));
const foldSpelling = (x: string) => x.replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

/** best area of one governorate on this line */
function bestAreaInGov(work: string, gov: string, govIsExplicit: boolean): AreaCand | null {
  let best: AreaCand | null = null;
  for (const { a, re } of AREA_RE[gov] || []) {
    const m = re.exec(work);
    if (!m) continue;
    const t = m[0].trim();
    if (AREA_PREPOSITION.test(t)) continue;
    // the area literally called "الحي" must not swallow every "حي <name>"
    if (t === "حي" || (t === "الحي" && !govIsExplicit)) continue;
    const after = work.slice(m.index + m[0].length);
    if (BUILDING_WORD.test(t) && /^\s*\d/.test(after)) continue;
    const cand: AreaCand = {
      area: a, gov, index: m.index, text: m[0],
      weak: LANDMARK_BEFORE.test(work.slice(0, m.index)),
      exact: a === t ? 2 : foldSpelling(a) === foldSpelling(t) ? 1 : 0,
    };
    if (!best || betterArea(cand, best)) best = cand;
  }
  return best;
}

/** does some official area cover the span [from, to) of this line (i.e. the span is part of an area name)? */
function areaCovers(work: string, from: number, to: number, govs: string[], strictly: boolean): boolean {
  // only an area whose own name contains the text can cover it — a small, cached shortlist
  for (const { gov, re } of areasContaining(work.slice(from, to))) {
    if (govs.length !== ALL_GOVS.length && !govs.includes(gov)) continue;
    {
      const m = re.exec(work);
      if (!m) continue;
      const s = m.index, e = m.index + m[0].length;
      if (s <= from && e >= to && (!strictly || e - s > to - from)) return true;
    }
  }
  return false;
}

export function parseOrderMessage(raw: string, opts: ParseOptions = {}): ParsedOrder {
  return run(raw, opts, false).order;
}

/**
 * Same as parseOrderMessage, plus which corrections over the original tool fired on this message
 * (diagnostics for the differential test; costs a second, legacy-mode parse).
 */
export function parseOrderMessageTraced(raw: string, opts: ParseOptions = {}): { order: ParsedOrder; fixes: FixCode[] } {
  return run(raw, opts, true);
}

/** the original area rule for one line: priority province's list first, then the rest; first hit wins */
function legacyAreaOnLine(work: string, priorityGov: string | null): { area: string; gov: string; re: RegExp } | null {
  const allGovs = Object.keys(AREAS_BY_GOVERNORATE);
  const order = priorityGov ? [priorityGov, ...allGovs.filter((g) => g !== priorityGov)] : allGovs;
  for (const gov of order) {
    for (const { a: area, re } of AREA_RE[gov] || []) {
      const m = work.match(re);
      if (m) {
        // an address preposition ("أمام") colliding with a short area name ("الإمام")
        if (AREA_PREPOSITION.test(m[0].trim())) continue;
        return { area, gov, re };
      }
    }
  }
  return null;
}

function run(raw: string, opts: ParseOptions, trace: boolean): { order: ParsedOrder; fixes: FixCode[] } {
  const areaAliases = opts.areaAliases || {};
  const fix = !opts.legacyCompat;
  const issues = new Set<IssueCode>();
  const fired = new Set<FixCode>();

  let text = normalizeDigits(String(raw ?? ""));
  if (fix) {
    const cleaned = text.replace(BIDI_MARKS, "").replace(PICTOGRAPHS, " ");
    if (cleaned !== text) { fired.add("invisible_chars"); text = cleaned; }
  }
  // punctuation is dropped below, but "المنطقة:" with a colon is certainly a label — remember
  // which lines had one (keyed by the line as it looks after the clean-up)
  const tidy = (l: string) => l.replace(/[:؛;]/g, " ").replace(/[^\S\n]+/g, " ").trim();
  const labelColonLines = new Set(
    text.split("\n").filter((l) => /(?:المحافظة|محافظة|المنطقة|المدينة|القضاء|الناحية)\s*[:：]/.test(l)).map(tidy),
  );
  text = text.replace(/[:؛;]/g, " "); // normalize punctuation
  text = text.replace(/[^\S\n]+/g, " "); // collapse exotic/duplicate spaces (keep newlines)
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  const out: ParsedOrder = {
    clientName: "A",
    phone: "",
    phone2: "",
    province: "",
    area: "",
    address: "",
    deliveryNote: "",
    productText: "",
    price: null,
    priceCandidates: [],
    type: "DEFAULT",
    employee: null,
    issues: [],
  };
  const priceCandValues: number[] = [];
  let provinceFromArea: string | null = null; // area whose list decided the province (no explicit province)
  let areaUnverified = false; // area is a guess: a "حي …" phrase or a landmark, not a confident list match
  let govExplicit = false;
  let provinceTypedText: string | null = null; // the province as the customer wrote it (Arabic)
  let provinceConflict = false; // a second, different province was named later in the message
  let provinceTie = false; // the area that decided the province exists in several provinces
  let provinceGuessed = false; // province taken from a landmark-position area
  let provinceAliasUnsure = false; // province named by an alias that is also an area elsewhere
  let areaConfirmsProvince = false; // a confident area from the named province's own list
  const finish = (): { order: ParsedOrder; fixes: FixCode[] } => {
    if (out.price === null) issues.add("price_missing");
    else if (out.price < 1000 && out.type === "DEFAULT") issues.add("price_too_low");
    const distinct = [...new Set(priceCandValues)];
    if (out.price !== null) distinct.sort((a, b) => Number(b === out.price) - Number(a === out.price));
    out.priceCandidates = distinct;
    if (distinct.length > 1) issues.add("price_ambiguous");
    if (!out.phone && !issues.has("phone_invalid")) issues.add("phone_missing");
    if (!out.province) issues.add("province_missing");
    else if (provinceConflict || provinceGuessed || (provinceTie && !govExplicit) || (provinceAliasUnsure && !areaConfirmsProvince)) issues.add("province_ambiguous");
    else if (!fix && provinceFromArea && !govExplicit && areaGovernorateCount(provinceFromArea) > 1) issues.add("province_ambiguous");
    if (fix && !out.area && out.province && provinceTypedText) {
      // "الكوت" alone: the province's short name is also its main city in the official list.
      // With no other area in the message, the city is the area.
      const typed = foldSpelling(provinceTypedText.replace(/^ال/, ""));
      const city = (AREAS_BY_GOVERNORATE[out.province] || []).find((a) => foldSpelling(a.replace(/^ال/, "")) === typed);
      if (city) { out.area = city; fired.add("area_choice"); }
    }
    if (!out.area) issues.add("area_missing");
    else if (areaUnverified) issues.add("area_unverified");
    if (!out.productText) issues.add("product_missing");
    out.issues = ISSUE_ORDER.filter((c) => issues.has(c));
    return { order: out, fixes: [...fired] };
  };

  // "استبدال" (or a variant) anywhere in the message => this is an exchange order
  if (EXCHANGE_PATTERN.test(text)) out.type = "EXCHANGE";

  if (!lines.length) return finish();

  // an order often opens with the employee's own name (they tag who took it), e.g. "يوسف"
  {
    const first = lines[0].trim();
    const empMatch =
      (Object.prototype.hasOwnProperty.call(EMP_ALIASES, first) ? EMP_ALIASES[first] : undefined) ||
      EMPLOYEES.find((e) => e.toLowerCase() === first.toLowerCase());
    if (empMatch) { out.employee = empMatch; lines.shift(); }
  }
  if (!lines.length) return finish();

  const noteParts: string[] = [];
  const sizeTokens: string[] = [];

  const stripProductSize = (lineIn: string): string => {
    let line = lineIn;
    const m = line.match(SIZE_TOKEN);
    if (m) {
      sizeTokens.push(m[0].toUpperCase());
      const legacyLine = line.replace(m[0], "").trim().replace(/مقاس\s*$/, "").trim();
      if (fix) {
        // FIX product_block: drop the size label together with the token wherever it sits —
        // the original only dropped "مقاس" at the very end, so "هودي مقاس XL استبدال" kept
        // "مقاس" in the product name and "المقاس XL" left a stray "ال"
        const at = line.indexOf(m[0]);
        const head = line.slice(0, at).replace(/(?:ال)?(?:مقاس|قياس)\s*$/, "");
        line = (head + " " + line.slice(at + m[0].length)).replace(/\s{2,}/g, " ").trim();
        if (line !== legacyLine) fired.add("product_block");
      } else line = legacyLine;
    }
    // a size descriptor ("اكبر شي") is a size, not product text — pull it into the delivery note
    const dm = line.match(SIZE_DESCRIPTOR);
    if (dm) {
      noteParts.push(dm[0].trim());
      line = line.replace(dm[0], " ").replace(/\s{2,}/g, " ").trim();
    }
    return line;
  };

  // ---- product block ----
  // Original rule: line 1 is the product, plus every following line until one is clearly not a
  // product (a phone, a bare number, or an address/governorate/price/measurement line).
  const legacyProductIdx: number[] = [0];
  for (let i = 1; i < lines.length; i++) {
    const candidate = lines[i];
    const normalizedCandidate = normalizeDigits(candidate).replace(/\s/g, "");
    const isPureNumber = /^[0-9]+([.,][0-9]+)?$/.test(normalizedCandidate);
    const isPhone = /(?:(?:\+|00)?964)?0?7\d{9}/.test(normalizedCandidate);
    if (isPureNumber || isPhone) break;
    if (looksLikeAddressOrMeta(candidate)) break;
    legacyProductIdx.push(i);
  }
  let productIdx = legacyProductIdx;
  const productSource = lines.slice(); // product text per line (labels removed by the fix below)
  if (fix) {
    // FIX product_block. The product is the first run of lines that are not something else:
    //  - a line that is plainly a phone / number / price / size / location / note is skipped
    //    even when it comes first (orders are not always written product-first);
    //  - "المنتج:" / "الطلب:" labels are dropped, not kept as product text;
    //  - a size-only line ("قياس 42", "المقاس XL") inside the block goes to the delivery note;
    //  - dashed phones, currency lines, Latin-script provinces and address lines end the block.
    const isExchangeOnly = (l: string) => l.replace(EXCHANGE_REST, " ").trim() === "";
    const isPhoneLine = (l: string) => /(?:(?:\+|00)?964)?0?7\d{9}/.test(l.replace(/[\s-]/g, ""));
    const isPureNumber = (l: string) => /^[0-9]+([.,][0-9]+)?$/.test(l.replace(/\s/g, ""));
    const strongNonProduct = (l: string): boolean =>
      isPureNumber(l) || isPhoneLine(l) || isSizeOnlyLine(l) || isExchangeOnly(l) ||
      NON_PRODUCT_LABEL.test(l) || PRICE_SHAPED.test(l) || CURRENCY.test(l) || MEASUREMENT_LINE.test(l) ||
      ADDR_START.test(l) || ADDR_WORD_GUARDED.test(l) || CONTACT_NOTE_PATTERN.test(l) || NOTE_WORDS.test(l) || /توصيل|الساع[ةه]/.test(l) ||
      startsWithGovernorate(l) || isWholeLineArea(l);
    const endsBlock = (l: string): boolean =>
      isPureNumber(l) || isPhoneLine(l) || looksLikeAddressOrMeta(l) || !!matchEnglishGovernorate(l) ||
      CURRENCY.test(l) || PRICE_SHAPED.test(l) || ADDR_START.test(l) || ADDR_WORD_GUARDED.test(l) || NON_PRODUCT_LABEL.test(l) ||
      CONTACT_NOTE_PATTERN.test(l) || NOTE_WORDS.test(l) || /توصيل/.test(l);
    const chosen: number[] = [];
    let state: "before" | "in" = "before";
    for (let i = 0; i < lines.length; i++) {
      const labelled = PRODUCT_LABEL.test(lines[i]);
      const l = labelled ? lines[i].replace(PRODUCT_LABEL, "").trim() : lines[i];
      if (isExchangeOnly(l) || isSizeOnlyLine(l)) continue; // never product text; never ends the block
      if (state === "before") {
        if (!labelled && strongNonProduct(l)) continue;
        state = "in";
      } else if (!labelled && endsBlock(l)) break;
      productSource[i] = l;
      chosen.push(i);
    }
    if (chosen.length !== legacyProductIdx.length || chosen.some((v, k) => v !== legacyProductIdx[k]) || chosen.some((i) => productSource[i] !== lines[i])) {
      fired.add("product_block");
    }
    productIdx = chosen;
  }
  const productLines = productIdx.map((i) => stripProductSize(productSource[i]));
  // the product name never carries numbers — digits are measurements/sizes/quantities
  out.productText = productLines
    .map((p) => p.replace(/[0-9]+/g, " ").replace(EXCHANGE_STRIP, " ").replace(/\s{2,}/g, " ").trim())
    .filter(Boolean)
    .join(" + ");
  if (sizeTokens.length) {
    // same size on every product: say it once; otherwise list them in product order
    const uniqueSizes = [...new Set(sizeTokens)];
    noteParts.push("المقاس: " + (uniqueSizes.length === 1 ? uniqueSizes[0] : sizeTokens.join("/")));
  }

  const productSet = new Set(productIdx);
  const restLines = lines.filter((_, i) => !productSet.has(i));
  const addressParts: string[] = [];
  const priceCands: PriceCand[] = []; // every price-like number; the winner is chosen once, below

  // area bookkeeping for the area_choice fix
  let areaStrong = false; // a confident area has been found: later lines cannot replace it
  let areaSourceText = ""; // the text that matched the chosen area
  let pendingHay: { text: string; lineIdx: number } | null = null; // unlisted "حي <name>"
  let pendingWeak: { cand: AreaCand; lineIdx: number; tie: boolean } | null = null; // landmark-position area

  // pass 1: strip phone / price / province / area from each line, keep per-line flags for later
  const lineWorks: LineWork[] = restLines.map((line, lineIdx) => {
    let work = stripFillers(line);
    if (fix && work !== line && AREAS_WITH_FILLER_WORD.some((re) => re.test(line))) {
      // FIX area_choice: "زين" is a filler word, but also half of the area "زين القوس" —
      // never strip a filler out of the middle of an official area name
      work = line;
      fired.add("area_choice");
    }
    if (fix) {
      // FIX line_cleanup: the exchange marker and a "المحافظة" label are flags/labels, not address
      let cleaned = work.replace(EXCHANGE_REST, " ").replace(/\s{2,}/g, " ").trim();
      const lab = cleaned.match(PROVINCE_LABEL);
      // ...unless the word opens a longer official area name ("المنطقة الخضراء", "المدينة القديمة")
      // and what follows the word is not an official area by itself ("المنطقة: الحديد جامع الإمام علي")
      const opensLongerArea = !!lab &&
        areasContaining(lab[0]).some((x) => { const m = x.re.exec(cleaned); return !!m && m.index === 0 && m[0].length > lab[0].length; });
      const restIsArea = !!lab && startsWithArea(cleaned.replace(PROVINCE_LABEL, " ").trim());
      // "المنطقة: الخضراء" (with a colon) is a label and an area. Without the colon,
      // "المنطقة الخضراء" reads as the longer official name (Baghdad's), not as the
      // label followed by the shorter one (Kirkuk's "الخضراء"). The owner confirmed this
      // reading on 2026-12-15, so it is taken as sure and not marked for a check.
      const labelHasColon = labelColonLines.has(line);
      const opensArea = opensLongerArea && (!restIsArea || !labelHasColon);
      if (lab && !opensArea) cleaned = cleaned.replace(PROVINCE_LABEL, " ").replace(/\s{2,}/g, " ").trim();
      if (cleaned !== work) { fired.add("line_cleanup"); work = cleaned; }
    }
    work = work.replace(ADDRESS_LABELS, " ").trim();

    // --- phone: tolerant of spaces/dashes between digit groups and the +964 / 00964 prefixes;
    // supports a second distinct number; auto-corrects a number pasted backwards (RTL slip) ---
    const workBeforePhones = work;
    const rawPhoneMatches = work.match(new RegExp(PHONE_RE_SRC, "g")) || [];
    const phoneDigits = rawPhoneMatches.map((m) => m.replace(/\D/g, ""));
    rawPhoneMatches.forEach((rawMatch) => { work = work.replace(rawMatch, " "); });
    (work.match(/\d{10,11}/g) || []).forEach((run) => {
      const reversed = run.split("").reverse().join("");
      if (/^0?7\d{9}$/.test(reversed)) {
        phoneDigits.push(reversed);
        work = work.replace(run, " ");
      }
    });
    if (phoneDigits.length) {
      phoneDigits.forEach((pd) => {
        const digits = pd.replace(/^(00)?964/, "").replace(/^0/, "");
        if (!/^7\d{9}$/.test(digits)) return;
        const full = "964" + digits;
        if (!out.phone) {
          out.phone = full;
        } else if (!out.phone2 && full !== out.phone) {
          out.phone2 = full;
        }
      });
      work = work.replace(PHONE_LABELS, " ").trim();
      if (fix && rawPhoneMatches.length > 1) {
        // FIX line_cleanup: the "و" joining two numbers ("077… و 078…") is not address text
        const w = work.replace(/(?:^|\s)و(?=\s|$)/g, " ").replace(/\s{2,}/g, " ").trim();
        if (w !== work) { fired.add("line_cleanup"); work = w; }
      }
    }
    // issue only (never changes a field): digits that look like a phone but are not a valid
    // Iraqi mobile —
    //  (a) a number glued to extra digits ("077012345678": one digit too many), or one whose
    //      last digit was borrowed across a space from the next number ("0770123456 5");
    //  (b) a long digit cluster left over once the valid numbers are removed: 8+ digits in a
    //      row is too long for a price, as is a 9+ digit spaced cluster starting like a phone.
    {
      const re = new RegExp(PHONE_RE_SRC, "g");
      let pm: RegExpExecArray | null;
      while ((pm = re.exec(workBeforePhones))) {
        const before = workBeforePhones.charAt(pm.index - 1);
        const after = workBeforePhones.charAt(pm.index + pm[0].length);
        if (/\d/.test(before) || /\d/.test(after) || /[\s-]\d$/.test(pm[0])) issues.add("phone_invalid");
      }
      if (/\d{8,}/.test(work) || /(?:^|[^\d])(?:00964|\+?964|0|7)(?:[\s-]?\d){8,}/.test(work)) issues.add("phone_invalid");
    }

    // --- price: collect candidates on this line (don't commit yet). "X الف" and any line with a
    // price label (السعر/المبلغ/مع التوصيل…) are "labeled" so they beat a bare building number ---
    const thousandMatch = work.match(/(\d{1,3})\s*(الف|ألف)/);
    const hasPriceLabel =
      !!thousandMatch ||
      /الحساب الكلي|المبلغ الكلي|السعر الكلي|المبلغ|السعر/.test(work) ||
      /مع التوصيل|بدون توصيل|شامل التوصيل/.test(work);
    // a delivery fee written next to the item price ("السعر 25 الف + 5 توصيل"): the total is not
    // stated, so no single number is safely the price. Keep the original's pick but record the
    // fee and the sum as candidates, which raises price_ambiguous. (issue only)
    let feeExpr: string | null = null;
    if (hasPriceLabel) {
      const fm =
        work.match(/\+\s*(\d{1,7})(?:\s*(?:الف|ألف))?(?:\s*(?:لل|ال)?توصيل)?/) ||
        work.match(/(?:و\s*)?(\d{1,7})(?:\s*(?:الف|ألف))?\s*(?:لل|ال)?توصيل(?!\s*مجاني)/) ||
        work.match(/(?:و\s*)?(?:ال)?توصيل\s*(\d{1,7})(?:\s*(?:الف|ألف))?/);
      const baseStr = thousandMatch ? thousandMatch[0] : "";
      if (fm && !(baseStr && fm[0].includes(baseStr) && !/\+/.test(fm[0]) && work.replace(fm[0], "").match(/\d/) === null)) {
        const n = parseInt(fm[1], 10);
        const fee = n < 1000 ? n * 1000 : n;
        const others = (work.replace(fm[0], " ").match(/\d{1,3}(?:[,.]\d{3})+|\d+/g) || []).map((x) => parseInt(x.replace(/[,.]/g, ""), 10)).map((x) => (x < 1000 ? x * 1000 : x));
        if (others.length) {
          priceCandValues.push(fee);
          for (const o of others) priceCandValues.push(o + fee);
          feeExpr = fm[0];
        }
      }
    }
    if (thousandMatch) {
      priceCands.push({ val: parseInt(thousandMatch[1], 10) * 1000, str: thousandMatch[0], idx: lineIdx, labeled: true });
    }
    {
      const plainRe = /\d{1,3}(?:[,.]\d{3})+|\d{4,7}/g;
      let pm: RegExpExecArray | null;
      while ((pm = plainRe.exec(work))) {
        const num = parseInt(pm[0].replace(/[,.]/g, ""), 10);
        if (num < 250) continue;
        // FIX price_address_number: an unlabelled number right after دار/زقاق/محلة/عمارة… is a
        // house or alley number. The original let "دار 1450" beat a bare "47" price line.
        if (fix && !hasPriceLabel && ADDRESS_NUMBER_BEFORE.test(work.slice(0, pm.index))) { fired.add("price_address_number"); continue; }
        priceCands.push({ val: num, str: pm[0], idx: lineIdx, labeled: hasPriceLabel });
      }
    }
    // Iraqi prices are written in thousands: a bare 2–3 digit number on a price line means that
    // many thousand ("الحساب الكلي 33" => 33000). Only on a price line.
    if (hasPriceLabel && !thousandMatch) {
      (work.match(/(?<!\d)\d{2,3}(?!\d)/g) || []).forEach((m) => {
        const num = parseInt(m, 10);
        if (num >= 10) priceCands.push({ val: num * 1000, str: m, idx: lineIdx, labeled: true });
      });
    }
    if (fix && !thousandMatch && !priceCands.some((c) => c.idx === lineIdx) && /الحساب الكلي|المبلغ الكلي|السعر الكلي|المبلغ|السعر/.test(work)) {
      // FIX price_single_digit: on a line with an explicit price label, a single digit is also
      // a price in thousands ("السعر: 8" = 8,000). The original required 2–3 digits and
      // reported no price at all. Only with a real label, and only when it is the line's sole number.
      const nums = work.match(/\d+/g) || [];
      if (nums.length === 1 && /^[1-9]$/.test(nums[0])) {
        priceCands.push({ val: parseInt(nums[0], 10) * 1000, str: nums[0], idx: lineIdx, labeled: true });
        fired.add("price_single_digit");
      }
    }
    if (fix && feeExpr) {
      // the fee expression is not address text
      const w = work.replace(feeExpr, " ").replace(/\s{2,}/g, " ").trim();
      if (w !== work) { fired.add("line_cleanup"); work = w; }
    }
    if (fix && CURRENCY.test(work) && /\d/.test(work)) {
      // FIX line_cleanup: the currency word after a price ("25000 دينار عراقي") is not address text
      work = work.replace(/دينار(?:\s+عراقي)?|د\.ع|(?<![A-Za-z])IQD(?![A-Za-z])/gi, " ").replace(/\s{2,}/g, " ").trim();
      fired.add("line_cleanup");
    }
    work = work.replace(PRICE_LABELS, " ").trim();

    // --- governorate: the LEFTMOST one in the line (the province is written before the area).
    // A governorate name directly preceded by حي/شارع/جسر/طريق is a street or neighbourhood
    // named after it ("شارع بغداد" in Mosul), not a governorate mention ---
    // FIX province_guard — a hit is also rejected when it is really:
    //  - a building word: "عمارة 7 شقة 3" is building 7, not the province العمارة ميسان;
    //  - part of an official area name: "معارض النجف" (in بابل), "جامعة ذي قار";
    //  - a second, different province after one was already named (the first one stands and
    //    province_ambiguous is raised instead of silently switching).
    const rejectGovHit = (m: RegExpExecArray, govAr: string): boolean => {
      const end = m.index + m[0].length;
      if (BUILDING_WORD.test(m[0].trim()) && /^\s*\d/.test(work.slice(end))) return true;
      if (govExplicit && out.province) {
        // once the province is known, a name that is also one of ITS areas is the area — incl.
        // the province's own short name on a later line ("الكوت واسط" then "المنطقة: الكوت")
        if (areaCovers(work, m.index, end, [out.province], false)) return true;
      } else if (areaCovers(work, m.index, end, ALL_GOVS, true)) return true;
      if (govExplicit && out.province && govAr !== out.province) { provinceConflict = true; return true; }
      return false;
    };
    // FIX province_guard: a province written in Latin letters ("salahuddin - القادسية") is the
    // province. An Arabic name beside it that is one of ITS areas is then the area, even when
    // that name is also another province's old name (القادسية = الديوانية).
    if (fix && !(govExplicit && out.province)) {
      const latin = matchEnglishGovernorate(work);
      if (latin) { out.province = latin.ar; govExplicit = true; fired.add("province_guard"); }
    }
    let govHit: string | null = null;
    let govHitPattern: RegExp | null = null;
    let govHitIndex = Infinity;
    let govHitText: string | null = null;
    let govHitSpan: [number, number, number] | null = null; // start, end, 1 = canonical name
    for (const gov of GOV_RE) {
      let firstValid: { m: RegExpExecArray; re: RegExp } | null = null; // the original's pick: first variant in list order
      let leftmost: { m: RegExpExecArray; re: RegExp } | null = null;
      for (const re of gov.variants) {
        const m = re.exec(work);
        if (!m) continue;
        if (/(^|\s)(حي|شارع|جسر|طريق)\s*$/.test(work.slice(0, m.index))) continue;
        if (fix && rejectGovHit(m, gov.ar)) { fired.add("province_guard"); continue; }
        if (!firstValid) firstValid = { m, re };
        if (!leftmost || m.index < leftmost.m.index) leftmost = { m, re };
        if (!fix) break; // first matching variant for this gov is enough; keep scanning other govs
      }
      // FIX province_guard: of a province's own names take the LEFTMOST on the line. In
      // "ذيقار الناصرية قرب…" the original stripped "الناصرية" (earlier in its alias list) as the
      // province and left "ذيقار" in the address, losing the area الناصرية.
      const pick = fix ? leftmost : firstValid;
      if (!pick) continue;
      if (fix && firstValid && pick.re !== firstValid.re) fired.add("province_guard");
      const { m, re } = pick;
      if (m.index < govHitIndex) { govHit = gov.ar; govHitPattern = re; govHitIndex = m.index; govHitText = m[0].trim(); govHitSpan = [m.index, m.index + m[0].length, re === gov.variants[0] ? 1 : 0]; }
    }
    if (fix && govHit) {
      // the province written twice, once in Latin letters ("simawa، السماوة"): the Latin
      // copy is the same province again, not part of the address
      const again = matchEnglishGovernorate(work);
      if (again && again.ar === govHit) { work = work.replace(again.re, " ").replace(/\s{2,}/g, " ").trim(); fired.add("province_guard"); }
    }
    if (!govHit) {
      const enHit = matchEnglishGovernorate(work);
      if (enHit) {
        if (fix && govExplicit && out.province && enHit.ar !== out.province) { provinceConflict = true; fired.add("province_guard"); }
        else { govHit = enHit.ar; govHitPattern = enHit.re; }
      }
    }
    // issue only: a province given by an old/alternate name that is also an official area of
    // ANOTHER province ("القادسية" = الديوانية, but also an area of الكوت, بغداد, النجف…) is
    // unsure until an area of that province confirms it
    if (govHit && govHitSpan && !govHitSpan[2] && !govExplicit) {
      const others = ALL_GOVS.filter((g) => g !== govHit);
      if (areaCovers(work, govHitSpan[0], govHitSpan[1], others, false)) provinceAliasUnsure = true;
    }
    // strip the governorate mention before the area search so a word inside a compound province
    // name (العمارة in "العمارة ميسان") can't be mistaken for the area
    if (govHitPattern) { work = work.replace(govHitPattern, " ").replace(/\s{2,}/g, " ").trim(); }

    // --- area ---
    let areaFound: string | null = null;
    let areaGov: string | null = null;
    let areaFromFallback = false;
    if (!fix) {
      // original rule: same-line governorate's list first, then the message-level province, then
      // the rest; first hit wins; a later line overwrites an earlier one
      const hit = legacyAreaOnLine(work, govHit || out.province || null);
      if (hit) {
        areaFound = hit.area; areaGov = hit.gov;
        work = work.replace(hit.re, " ").trim();
      }
      // fallback: an unrecognized "حي <name>" neighbourhood is the area when a province is known
      if (!areaFound && (govHit || out.province)) {
        const hm = work.match(/(?:^|\s)(حي\s+[ء-ي]{2,})/);
        if (hm) {
          const nm = hm[1].replace(/^حي\s+/, "");
          if (!ADDR_WORDS.test(nm) && !AREA_PREPOSITION.test(nm)) {
            areaFound = hm[1].trim();
            areaFromFallback = true;
            work = work.replace(hm[1], " ").replace(/\s{2,}/g, " ").trim();
          }
        }
      }
    } else {
     const workBeforeArea = work;
     if (!areaStrong) {
      // FIX area_choice:
      //  - the FIRST confident area stands: a later line ("شارع 20 قرب المولدة", "قرب صيدلية
      //    الشفاء") can no longer overwrite it with a street or landmark that shares a name
      //    with some area;
      //  - when the province was named, only that province's areas are accepted (the CSV needs
      //    a matching pair) — otherwise the longest match across all provinces wins instead of
      //    the first province in list order, and a tie between provinces raises province_ambiguous;
      //  - a name that follows قرب/مقابل/صيدلية/جامع… is a landmark: used only if nothing
      //    better turns up, and then flagged area_unverified;
      //  - "حي" alone never matches the area called "الحي"; "عمارة 7" never matches "العمارة".
      const explicitGov = govHit || (govExplicit ? out.province : null);
      let cand: AreaCand | null = null;
      let tie = false;
      if (explicitGov) {
        cand = bestAreaInGov(work, explicitGov, true);
      } else {
        const perGov: AreaCand[] = [];
        for (const g of Object.keys(AREA_RE)) {
          const c = bestAreaInGov(work, g, false);
          if (!c) continue;
          perGov.push(c);
          // the same text matching in two provinces is a tie even when one spelling is closer
          if (!cand) cand = c;
          else if (sameRank(c, cand)) { tie = true; if (betterArea(c, cand)) cand = c; }
          else if (betterArea(c, cand)) { cand = c; tie = false; }
        }
        // "منطقة الحرية" wins as the longest name, but "الحرية" inside it is an area of other
        // provinces too. With no province written, the text does not say which one is meant.
        if (cand && !cand.weak && !tie) {
          const w = cand, end = w.index + w.text.length;
          // only when the winner is "<generic word> + <name>" and the bare name is the other
          // province's area: a longer distinctive name ("حي الجامعة الثانية") stays unflagged
          const generic = w.text.trim().match(/^(?:منطقة|المنطقة|حي|الحي|ناحية|قضاء|مدينة)\s+/);
          // the bare name must be the WHOLE rest of the winner ("الحرية" in "منطقة الحرية"), not
          // just its last word ("الرفاعي" in "ناحية سيد احمد الرفاعي")
          const lead = (t: string) => t.length - t.trimStart().length;
          const restStart = generic ? w.index + lead(w.text) + generic[0].length : -1;
          tie = !!generic && !SURE_AREAS.has(w.area) &&
            perGov.some((c) => c.gov !== w.gov && !c.weak && c.index + c.text.length === end && c.index + lead(c.text) === restStart);
        }
      }
      if (cand && !cand.weak) {
        areaFound = cand.area; areaGov = cand.gov; areaStrong = true; areaSourceText = cand.text.trim();
        if (tie) provinceTie = true;
        if (explicitGov) areaConfirmsProvince = true;
        let before = work.slice(0, cand.index);
        const pre = before.match(AREA_PREFIX_BEFORE);
        if (pre && !/^(?:منطقة|المنطقة|حي|الحي|ناحية|قضاء|مدينة)/.test(cand.text.trim())) before = before.slice(0, pre.index);
        work = (before + " " + work.slice(cand.index + cand.text.length)).replace(/\s{2,}/g, " ").trim();
      } else {
        if (cand && !pendingWeak) pendingWeak = { cand, lineIdx, tie };
        if (!pendingHay && (govHit || out.province)) {
          const hm = work.match(/(?:^|\s)(حي\s+[ء-ي]{2,})/);
          if (hm) {
            const nm = hm[1].replace(/^حي\s+/, "");
            if (!ADDR_WORDS.test(nm) && !AREA_PREPOSITION.test(nm)) pendingHay = { text: hm[1], lineIdx };
          }
        }
      }
     }
     if (trace && !fired.has("area_choice")) {
       // diagnostics only: would the original rule have treated this line differently?
       const hit = legacyAreaOnLine(workBeforeArea, govHit || out.province || null);
       const legacyWork = hit ? workBeforeArea.replace(hit.re, " ").trim() : workBeforeArea;
       const legacyHay = !hit && (govHit || out.province) && /(?:^|\s)(حي\s+[ء-ي]{2,})/.test(workBeforeArea);
       if ((hit ? hit.area : null) !== areaFound || (hit ? hit.gov : null) !== areaGov || legacyWork !== work || legacyHay) fired.add("area_choice");
     }
    }

    // explicit governorate mention wins; an area-only line may set the province but never
    // overrides one that was explicitly named earlier in the message
    if (govHit) { out.province = govHit; govExplicit = true; provinceFromArea = null; if (govHitText) provinceTypedText = govHitText; }
    else if (areaGov && !govExplicit) { out.province = areaGov; provinceFromArea = areaFound; }
    if (areaFound) { out.area = areaFound; areaUnverified = areaFromFallback; }

    const provFound = govHit || areaGov;

    // clean up leftover separators (e.g. "province - area - street" hyphenation)
    if (fix) {
      // FIX line_cleanup: "،", "/", "|" and a stray "+" are separators too, like "-"
      const legacyClean = work.replace(/\s*-\s*/g, " ").replace(/\s{2,}/g, " ").trim();
      work = work.replace(/(?<!\d)[،,]|[،,](?!\d)/g, " ").replace(/\s*[-\/|\\+]\s*/g, " ").replace(/\s{2,}/g, " ").trim();
      if (work !== legacyClean) fired.add("line_cleanup");
    } else {
      work = work.replace(/\s*-\s*/g, " ").replace(/\s{2,}/g, " ").trim();
    }

    return { work, provFound, areaFound, hadPhone: phoneDigits.length > 0 };
  });

  if (fix) {
    // area_choice, continued: nothing confident was found — fall back to the unlisted
    // "حي <name>" phrase, then to a landmark-position match; both are flagged for a human.
    const takeFrom = (lineIdx: number, textToStrip: string) => {
      const lw = lineWorks[lineIdx];
      lw.work = lw.work.replace(textToStrip.trim(), " ").replace(/\s{2,}/g, " ").trim();
    };
    if (!areaStrong && pendingHay) {
      const p: { text: string; lineIdx: number } = pendingHay;
      out.area = p.text.trim(); areaUnverified = true;
      takeFrom(p.lineIdx, p.text);
      lineWorks[p.lineIdx].areaFound = out.area;
    } else if (!areaStrong && pendingWeak) {
      const p: { cand: AreaCand; lineIdx: number; tie: boolean } = pendingWeak;
      if (!govExplicit || p.cand.gov === out.province) {
        out.area = p.cand.area; areaUnverified = true;
        takeFrom(p.lineIdx, p.cand.text);
        lineWorks[p.lineIdx].areaFound = out.area;
        if (!out.province) { out.province = p.cand.gov; lineWorks[p.lineIdx].provFound = p.cand.gov; provinceGuessed = true; }
      }
    }
    // the area was matched before the province was named, from another province's list:
    // switch to the named province's own entry for the same text, or flag it
    if (out.area && !areaUnverified && out.province && !(AREAS_BY_GOVERNORATE[out.province] || []).includes(out.area)) {
      const hit = (AREA_RE[out.province] || []).find((o) => { const m = o.re.exec(areaSourceText); return !!m && m[0].length === areaSourceText.length; });
      if (hit) out.area = hit.a; else areaUnverified = true;
    }
  }

  // choose the single price across the whole message: a labeled candidate (الف / سعر / مبلغ)
  // wins; otherwise the largest value. Only the winner is stripped from its line.
  for (const c of priceCands) priceCandValues.push(c.val);
  if (priceCands.length) {
    priceCands.sort((a, b) => Number(b.labeled) - Number(a.labeled) || b.val - a.val);
    const best = priceCands[0];
    out.price = best.val;
    if (lineWorks[best.idx]) {
      lineWorks[best.idx].work = lineWorks[best.idx].work.replace(best.str, " ").replace(/\s{2,}/g, " ").trim();
    }
  }

  // pass 2: size measurements — a height+weight pair written as two ADJACENT numbers (same line
  // or consecutive lines): >150 is the height, <140 the weight. A lone number is never a size.
  const measCand: MeasCand[] = [];
  lineWorks.forEach((entry, idx) => {
    let scan = entry.work;
    if (fix && SIZE_LABEL_WORD.test(scan)) {
      // FIX line_cleanup: "قياس 44" is a clothing size — it must not pair up with a height on
      // the next line as if it were a 44 kg weight (blanked with same-length padding)
      const blanked = scan.replace(/((?:قياس|مقاس|سايز|size)\s*)(\d{2,3})/gi, (_all, lab: string, num: string) => lab + "x".repeat(num.length));
      if (blanked !== scan) { fired.add("line_cleanup"); scan = blanked; }
    }
    // FIX measurement_pairing: a label must be a whole word — the original read the "ق" of
    // "قرب" as the weight abbreviation, turning "شارع 20 قرب المولدة" into a 20 kg weight
    const re = fix
      ? new RegExp("(?:(?<![ء-ي])(" + MEAS_LABEL + ")\\s*)?(\\d{2,3}(?:[.,]\\d{1,2})?)(?:\\s*(" + MEAS_LABEL + ")(?![ء-ي]))?", "g")
      : new RegExp("(?:(" + MEAS_LABEL + ")\\s*)?(\\d{2,3}(?:[.,]\\d{1,2})?)(?:\\s*(" + MEAS_LABEL + "))?", "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(scan))) {
      if (!m[2]) { if (m.index === re.lastIndex) re.lastIndex++; continue; }
      const val = parseFloat(m[2].replace(",", "."));
      const isH = H_LABEL.test(m[1] || "") || H_LABEL.test(m[3] || "");
      const isW = W_LABEL.test(m[1] || "") || W_LABEL.test(m[3] || "");
      const cat: "H" | "W" | null =
        isH && !isW ? "H" : isW && !isH ? "W" // a clear label wins
        : val > 150 && val <= 230 ? "H" : val >= 30 && val < 140 ? "W" : null; // else the value
      if (cat) measCand.push({ val, cat, idx, str: m[2] });
    }
  });
  const scrubMeasLabels = (s: string): string =>
    s.replace(HEIGHT_LABELS, " ").replace(WEIGHT_LABELS, " ")
      .replace(/(?:^|\s)[طق](?=\s|$)/g, " ").replace(/\s{2,}/g, " ").trim();
  const measLineIdx = new Set<number>();
  // original rule: walk the numbers in order and pair each with its neighbour
  const legacyPairs: [number, number][] = [];
  for (let i = 0; i < measCand.length - 1; i++) {
    const a = measCand[i], b = measCand[i + 1];
    if (a.cat !== b.cat && Math.abs(a.idx - b.idx) <= 1) { legacyPairs.push([i, i + 1]); i++; }
  }
  let pairs = legacyPairs;
  if (fix) {
    // FIX measurement_pairing: a height and weight on the SAME line pair up first. The original
    // paired a bare price line with the height below it ("46" + "طول 167 وزن 107" became height
    // 167 / weight 46) and then took the orphaned weight as the price: 107,000 instead of 46,000.
    const used = new Set<number>();
    const chosen: [number, number][] = [];
    for (let i = 0; i < measCand.length - 1; i++) {
      const a = measCand[i], b = measCand[i + 1];
      if (a.cat !== b.cat && a.idx === b.idx) { chosen.push([i, i + 1]); used.add(i); used.add(i + 1); i++; }
    }
    const left = measCand.map((_, i) => i).filter((i) => !used.has(i));
    for (let k = 0; k < left.length - 1; k++) {
      const a = measCand[left[k]], b = measCand[left[k + 1]];
      if (a.cat !== b.cat && Math.abs(a.idx - b.idx) <= 1) { chosen.push([left[k], left[k + 1]]); k++; }
    }
    chosen.sort((x, y) => x[0] - y[0]);
    if (chosen.length !== legacyPairs.length || chosen.some((c, k) => c[0] !== legacyPairs[k][0] || c[1] !== legacyPairs[k][1])) fired.add("measurement_pairing");
    pairs = chosen;
  }
  for (const [ia, ib] of pairs) {
    const a = measCand[ia], b = measCand[ib];
    { // an adjacent height+weight pair
      const h = a.cat === "H" ? a : b, w = a.cat === "W" ? a : b;
      noteParts.push(`طول ${h.val} وزن ${w.val}`);
      // strip the paired numbers (and any measurement labels) so they don't leak into the address
      lineWorks[a.idx].work = scrubMeasLabels(lineWorks[a.idx].work.replace(a.str, " "));
      lineWorks[b.idx].work = scrubMeasLabels(lineWorks[b.idx].work.replace(b.str, " "));
      measLineIdx.add(a.idx); measLineIdx.add(b.idx); // product-model lines, not address
    }
  }

  // price fallback: a lone 2–3 digit number left on its own line is a price written in thousands
  // (orders often just end with "33" meaning 33,000). Runs AFTER the measurement pass.
  // Every such lone number is recorded as a candidate, so two different ones raise
  // price_ambiguous; the first is still the one used, as in the original.
  if (out.price === null) {
    for (let idx = 0; idx < lineWorks.length; idx++) {
      const mm = lineWorks[idx].work.trim().match(/^(\d{2,3})$/);
      if (mm) {
        const val = parseInt(mm[1], 10) * 1000;
        priceCandValues.push(val);
        // issue only: a lone 151–230 is far more often a height whose weight is missing than
        // a 151,000–230,000 price — keep the original's reading but make a human look
        if (val > 150000 && val <= 230000) issues.add("price_ambiguous");
        if (out.price === null) {
          out.price = val;
          lineWorks[idx].work = "";
        }
      }
    }
  }

  // pass 3: whatever text remains on each line is a size keyword, a contact preference, or
  // address detail — checked in that order. Once a location has been seen, leftover lines are
  // address until the phone appears; after the phone come price/notes, not address.
  // FIX line_cleanup: the original's /دار\b/ can never match before a space (\b is ASCII-only),
  // so a "دار 24" line written after the phone number was silently dropped from the address
  const houseLine = (w: string): boolean => {
    if (!fix || !HOUSE_WORD.test(w) || ADDR_WORDS.test(w)) return false;
    fired.add("line_cleanup");
    return true;
  };
  let locSeen = false, phoneSeen = false;
  lineWorks.forEach(({ work, provFound, areaFound, hadPhone }, idx) => {
    if (provFound || areaFound) locSeen = true;
    if (SIZE_NOTE_PATTERN.test(work)) {
      noteParts.push(work.trim());
    } else if (CONTACT_NOTE_PATTERN.test(work) || DELIVERY_NOTE_PATTERN.test(work)) {
      // contact preferences and delivery-timing notes are recognized but deliberately dropped
    } else if (!measLineIdx.has(idx) && (ADDR_WORDS.test(work) || houseLine(work) || provFound || areaFound || (locSeen && !phoneSeen))) {
      const trimmed = work.trim();
      if (trimmed && !GENERIC_ADDRESS_FILLERS.has(trimmed)) {
        // FIX line_cleanup: a leftover that is only a bare number or punctuation is not an address
        if (fix && /^[\d\s.،,+*]*$/.test(trimmed)) fired.add("line_cleanup");
        else addressParts.push(trimmed);
      }
    }
    if (hadPhone) phoneSeen = true;
  });

  out.deliveryNote = noteParts.join(" - ");
  out.address = addressParts.filter(Boolean).join(" - ");
  if (fix) {
    // an orphaned "منطقة" / "حي" whose area name was taken out ("منطقة [الحي العسكري] قرب السيطرة")
    const addressBefore = out.address;
    out.address = out.address
      .replace(/(^|\s)(?:منطقة|المنطقة|حي|الحي)(?=\s+(?:قرب|مقابل|خلف|مجاور|جنب|بجانب|زقاق|محلة|شارع|دار|بناية|عمارة|شقة|فرع|تقاطع|الطابق|-)(?:\s|$))/g, "$1")
      .replace(/(^|\s)(?:منطقة|المنطقة|حي|الحي)\s*$/g, "$1")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (out.address !== addressBefore) fired.add("line_cleanup");
  }

  applyAreaAliases(out, text, areaAliases);

  return finish();
}

const ISSUE_ORDER: IssueCode[] = [
  "price_missing", "price_ambiguous", "price_too_low", "phone_missing", "phone_invalid",
  "province_missing", "province_ambiguous", "area_missing", "area_unverified", "product_missing",
];

/** Fill a missing area from a learned spelling. Never overrides a confident base match. */
function applyAreaAliases(out: ParsedOrder, fullText: string, areaAliases: AreaAliases): void {
  if (out.area) return;
  if (!areaAliases || !Object.keys(areaAliases).length) return;
  const pick = (str: string) => {
    const toks = String(str || "").split(/\s+/);
    for (const t of toks) {
      const key = normAlias(t);
      const hit = key && Object.prototype.hasOwnProperty.call(areaAliases, key) ? areaAliases[key] : undefined;
      if (key && hit && (!out.province || out.province === hit.province)) return { key, hit };
    }
    return null;
  };
  const found = pick(out.address) || pick(fullText);
  if (found) {
    out.area = found.hit.area;
    if (!out.province) out.province = found.hit.province;
    out.address = String(out.address || "")
      .split(/\s+/).filter((w) => normAlias(w) !== found.key).join(" ")
      .replace(/\s*-\s*/g, " ").replace(/\s{2,}/g, " ").replace(/^-+|-+$/g, "").trim();
  }
}

/**
 * The original tool's column-keyed row (delivery-company CSV headers plus "employee"), for
 * side-by-side comparison with the original parser and for CSV export.
 */
export function toLegacyRow(p: ParsedOrder): LegacyOrderRow {
  return {
    "client name": p.clientName,
    "primary phone number": p.phone,
    "secondary phone number": p.phone2,
    province: p.province,
    area: p.area,
    address: p.address,
    "delivery instruction": p.deliveryNote,
    "merchant order id": "",
    "product name": p.productText,
    price: p.price === null ? "" : String(p.price),
    "package size": "S", // locked constants in the original tool
    "is fragile": "FALSE",
    "temperature control": "FALSE",
    "payment on delivery": "TRUE",
    "shipment fee by customer": "False",
    type: p.type,
    fee_customer_payable: "",
    id_check: "FALSE",
    qlue_link_verification: "",
    employee: p.employee ?? EMPLOYEES[0],
  };
}

/** Coerce any phone shape into "964" + 10 digits, or "" when it is not a valid Iraqi mobile. */
export function normalizePhoneField(v: unknown): string {
  if (!v) return "";
  let digits = normalizeDigits(String(v)).replace(/\D/g, "");
  digits = digits.replace(/^(00)?964/, "").replace(/^0/, "");
  return /^7\d{9}$/.test(digits) ? "964" + digits : "";
}

/** Map a possibly-informal province/area onto the official spellings (mutates and returns). */
export function normalizeLocation<T extends { province?: string; area?: string }>(result: T): T {
  if (result.province) {
    const prov = result.province;
    const g =
      GOVERNORATES.find((x) => x.ar === prov) ||
      GOVERNORATES.find((x) => (x.altAr || []).includes(prov)) ||
      GOVERNORATES.find((x) => x.ar.replace(/\s+/g, "") === String(prov).replace(/\s+/g, ""));
    if (g) result.province = g.ar;
  }
  if (result.province && result.area && AREA_RE[result.province]) {
    const target = normAlias(result.area);
    const hit = AREA_RE[result.province].find((o) => normAlias(o.a) === target);
    if (hit) result.area = hit.a;
  }
  return result;
}

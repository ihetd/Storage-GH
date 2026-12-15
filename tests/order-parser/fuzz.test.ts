// Ground-truth fuzz test: 1,000 generated realistic order messages, each field scored against
// the known right answer.
//
//   npx tsx tests/order-parser/fuzz.test.ts                 # summary + pass/fail
//   npx tsx tests/order-parser/fuzz.test.ts --show price    # print failing cases for a field
//   npx tsx tests/order-parser/fuzz.test.ts --show price --all   # ...including flagged ones
//
// Outcome per field:
//   correct          right value, no issue raised
//   correct+flagged  right value, but an issue code asks a human to check it (costs time only)
//   flagged          wrong / missing value, and an issue code says so (safe: a human looks)
//   WRONG            wrong value and nothing warns about it (the dangerous one)

import { parseOrderMessage, type IssueCode, type ParsedOrder } from "../../src/lib/order-parser";
import { generateCases, type Case } from "./gen";

const N = 1000;
// --seed N re-runs the whole thing on a different 1,000 messages (the default seed is the one
// the fixes were developed against; other seeds are the honest check that they generalise)
const SEED = process.argv.includes("--seed") ? Number(process.argv[process.argv.indexOf("--seed") + 1]) : 1215;
const cases = generateCases(N, SEED);

type Field = "price" | "phone" | "phone2" | "province" | "area" | "product" | "type" | "address" | "deliveryNote";
const FIELDS: Field[] = ["price", "phone", "phone2", "province", "area", "product", "type", "address", "deliveryNote"];
type Outcome = "correct" | "correct+flagged" | "flagged" | "WRONG";

const RELEVANT: Record<Field, IssueCode[]> = {
  price: ["price_missing", "price_ambiguous", "price_too_low"],
  phone: ["phone_missing", "phone_invalid"],
  phone2: ["phone_invalid"],
  province: ["province_missing", "province_ambiguous"],
  // the official spelling of an area can differ per province, so an unsure province = an unsure area
  area: ["area_missing", "area_unverified", "province_ambiguous"],
  product: ["product_missing"],
  type: [],
  address: [],
  deliveryNote: [],
};

const squash = (s: string) => s.replace(/\s*-\s*/g, " ").replace(/\s+/g, " ").trim();

function isCorrect(field: Field, c: Case, p: ParsedOrder): boolean {
  const t = c.truth;
  switch (field) {
    case "price": return t.price !== null && p.price === t.price;
    case "phone": return p.phone === t.phone;
    case "phone2": return p.phone2 === t.phone2;
    case "province": return p.province === t.province;
    case "area": return p.area === t.area;
    case "product": return squash(p.productText) === squash(t.product);
    case "type": return p.type === t.type;
    case "address": return squash(p.address) === squash(t.addressDetail);
    case "deliveryNote": {
      const note = p.deliveryNote;
      if (!t.sizeToken && !t.heightWeight) return note === "";
      if (t.sizeToken && !new RegExp("(^|[^A-Za-z0-9])" + t.sizeToken + "($|[^A-Za-z0-9])").test(note)) return false;
      if (t.heightWeight && !note.includes(`طول ${t.heightWeight[0]} وزن ${t.heightWeight[1]}`)) return false;
      return true;
    }
  }
}

function score(field: Field, c: Case, p: ParsedOrder): Outcome {
  const flagged = RELEVANT[field].some((code) => p.issues.includes(code));
  // a message that is genuinely ambiguous about the price has exactly one right outcome: a flag
  if (field === "price" && c.truth.price === null) return p.issues.includes("price_ambiguous") ? "flagged" : "WRONG";
  if (isCorrect(field, c, p)) return flagged ? "correct+flagged" : "correct";
  return flagged ? "flagged" : "WRONG";
}

interface IssueStats {
  cleanTotal: number; // messages that must come back with issues = []
  cleanWithIssues: { c: Case; p: ParsedOrder }[];
  falseByCode: Record<string, number>; // raised although not expected
  missedByCode: Record<string, number>; // expected but not raised
  exact: number; // messages whose issue list is exactly the expected one
}
interface Run { label: string; counts: Record<Field, Record<Outcome, number>>; failures: Record<Field, { c: Case; p: ParsedOrder; o: Outcome }[]>; issues: IssueStats }
function run(label: string, legacyCompat: boolean): Run {
  const counts = {} as Run["counts"];
  const failures = {} as Run["failures"];
  for (const f of FIELDS) { counts[f] = { correct: 0, "correct+flagged": 0, flagged: 0, WRONG: 0 }; failures[f] = []; }
  const issues: IssueStats = { cleanTotal: 0, cleanWithIssues: [], falseByCode: {}, missedByCode: {}, exact: 0 };
  for (const c of cases) {
    const p = parseOrderMessage(c.message, { legacyCompat });
    {
      const want = c.truth.expectedIssues;
      const extra = p.issues.filter((i) => !want.includes(i));
      const missed = want.filter((i) => !p.issues.includes(i as IssueCode));
      for (const i of extra) issues.falseByCode[i] = (issues.falseByCode[i] || 0) + 1;
      for (const i of missed) issues.missedByCode[i] = (issues.missedByCode[i] || 0) + 1;
      if (!extra.length && !missed.length) issues.exact++;
      if (!want.length) { issues.cleanTotal++; if (p.issues.length) issues.cleanWithIssues.push({ c, p }); }
    }
    for (const f of FIELDS) {
      const o = score(f, c, p);
      counts[f][o]++;
      if (o !== "correct") failures[f].push({ c, p, o });
    }
  }
  return { label, counts, failures, issues };
}

const before = run("original behaviour", true);
const after = run("current module", false);

function table(r: Run) {
  console.log(`\n${r.label} — ${N} messages, seed ${SEED}`);
  console.log("field         correct  correct+flagged  flagged  WRONG");
  for (const f of FIELDS) {
    const c = r.counts[f];
    console.log(f.padEnd(13), String(c.correct).padStart(7), String(c["correct+flagged"]).padStart(16), String(c.flagged).padStart(8), String(c.WRONG).padStart(6));
  }
}
function issueTable(r: Run) {
  const s = r.issues;
  console.log(`  issue list exactly as expected: ${s.exact}/${N}`);
  console.log(`  clean messages (must have issues = []): ${s.cleanTotal}; with a false issue: ${s.cleanWithIssues.length} (${((100 * s.cleanWithIssues.length) / s.cleanTotal).toFixed(1)}%)`);
  console.log("  false issues by code (raised, not expected): " + (Object.entries(s.falseByCode).map(([k, v]) => `${k} ${v} (${((100 * v) / N).toFixed(1)}%)`).join(", ") || "none"));
  console.log("  missed issues by code (expected, not raised): " + (Object.entries(s.missedByCode).map(([k, v]) => `${k} ${v}`).join(", ") || "none"));
}
table(before);
issueTable(before);
table(after);
issueTable(after);

// ---- failure classes: which generator choices are over-represented among silent-wrong cases ----
function classes(r: Run, field: Field, outcome: Outcome = "WRONG") {
  const fails = r.failures[field].filter((x) => x.o === outcome);
  if (!fails.length) return;
  const base = new Map<string, number>(), hit = new Map<string, number>();
  for (const c of cases) for (const t of new Set(c.tags)) base.set(t, (base.get(t) || 0) + 1);
  for (const x of fails) for (const t of new Set(x.c.tags)) hit.set(t, (hit.get(t) || 0) + 1);
  const rows = [...hit.entries()]
    .map(([t, h]) => ({ t, h, rate: h / (base.get(t) || 1), lift: h / fails.length / ((base.get(t) || 1) / N) }))
    .filter((x) => x.lift > 1.5 && x.h >= 2)
    .sort((a, b) => b.h * b.lift - a.h * a.lift)
    .slice(0, 6);
  console.log(`  ${field} ${outcome} (${fails.length}): ` + rows.map((x) => `${x.t} ${x.h}/${base.get(x.t)}`).join(", "));
}
console.log("\nfailure classes, current module (generator choice: failures / messages with that choice):");
for (const f of FIELDS) { classes(after, f, "WRONG"); }

if (process.argv.includes("--show-false-issues")) {
  const limit = Number(process.argv[process.argv.indexOf("--limit") + 1]) || 20;
  for (const x of after.issues.cleanWithIssues.slice(0, limit)) {
    console.log(`\n--- #${x.c.id} false issue: ${x.p.issues.join(",")}  [${x.c.tags.join(", ")}]`);
    console.log(x.c.message);
    console.log(`  parsed: phone=${x.p.phone} province=${x.p.province} area=${x.p.area} price=${x.p.price} product=${x.p.productText}`);
    console.log(`  truth:  phone=${x.c.truth.phone} province=${x.c.truth.province} area=${x.c.truth.area} price=${x.c.truth.price} product=${x.c.truth.product}`);
  }
}
const showIdx = process.argv.indexOf("--show");
if (showIdx > 0) {
  const field = process.argv[showIdx + 1] as Field;
  const which = process.argv.includes("--before") ? before : after;
  const all = process.argv.includes("--all");
  const limit = Number(process.argv[process.argv.indexOf("--limit") + 1]) || 15;
  const list = which.failures[field].filter((x) => all || x.o === "WRONG");
  for (const x of list.slice(0, limit)) {
    console.log(`\n--- #${x.c.id} ${field} ${x.o}  [${x.c.tags.join(", ")}]`);
    console.log(x.c.message);
    const got = field === "product" ? x.p.productText : (x.p as unknown as Record<string, unknown>)[field];
    const want = field === "address" ? x.c.truth.addressDetail : field === "deliveryNote" ? `${x.c.truth.sizeToken} ${x.c.truth.heightWeight ?? ""}` : (x.c.truth as unknown as Record<string, unknown>)[field];
    console.log(`  want: ${JSON.stringify(want)}\n  got:  ${JSON.stringify(got)}   issues: ${x.p.issues.join(",")}  candidates: ${x.p.priceCandidates.join(",")}`);
  }
}

// ---- hand-written checks on the issue list: the list drives what staff see, so a false
// issue on a clean order is as bad as a missed one ----
const CLEAN: string[] = [
  "هودي اسود L\n07712345678\nبغداد المنصور قرب مول بابل\nالسعر 45 الف",
  "هودي اسود L\n0771 234 5678\nبغداد المنصور قرب مول بابل\nالسعر 45 الف",
  "هودي اسود L\n+964 771 234 5678\nبغداد المنصور قرب مول بابل\nالسعر 45 الف",
  "تراكسوت نايك XL\nطول 175 وزن 80\nالبصرة - الزبير - قرب الجامع\n٠٧٧٠١٢٣٤٥٦٧\n٣٣ الف مع التوصيل",
  "تيشيرت\n07701234567 - 07801234567\nبغداد\nزيونة\nمحلة 831 زقاق 22 دار 14\n25000",
  "شورت\nقياس 42\nاربيل عينكاوا عمارة 7 شقة 3\n07501234567\n18",
  "تيشيرت اسود استبدال\nكربلاء حي الحسين دار 1450\n07701234567\nالحساب الكلي 5 الف",
];
const MUST_FLAG: { msg: string; issue: IssueCode }[] = [
  { msg: "تيشيرت\n07701234567\nبغداد زيونة\nالسعر 25 الف + 5 توصيل", issue: "price_ambiguous" },
  { msg: "تيشيرت\n07701234567\nبغداد زيونة\n25\n30", issue: "price_ambiguous" },
  { msg: "تيشيرت\n07701234567\nبغداد زيونة", issue: "price_missing" },
  { msg: "تيشيرت\n07701234567\nبغداد زيونة\n0,500", issue: "price_too_low" },
  { msg: "تيشيرت\n07701234567\nبغداد زيونة\n175", issue: "price_ambiguous" },
  { msg: "تيشيرت\nبغداد زيونة\n25 الف", issue: "phone_missing" },
  { msg: "تيشيرت\n0770123456\nبغداد زيونة\n25 الف", issue: "phone_invalid" },
  { msg: "تيشيرت\n077012345678\nبغداد زيونة\n25 الف", issue: "phone_invalid" },
  { msg: "تيشيرت\n07701234567\nقرب الجامع\n25 الف", issue: "province_missing" },
  { msg: "تيشيرت\n07701234567\nحي العسكري\n25 الف", issue: "province_ambiguous" },
  { msg: "تيشيرت\n07701234567\nبغداد\nقرب الجامع\n25 الف", issue: "area_missing" },
  { msg: "تيشيرت\n07701234567\nبغداد حي الفلاني\n25 الف", issue: "area_unverified" },
  { msg: "07701234567\nبغداد زيونة\n25 الف", issue: "product_missing" },
];
let pinnedFailed = 0;
for (const msg of CLEAN) {
  const p = parseOrderMessage(msg);
  if (p.issues.length) { pinnedFailed++; console.log("FAIL: clean message got issues [" + p.issues.join(",") + "]: " + JSON.stringify(msg)); }
}
for (const { msg, issue } of MUST_FLAG) {
  const p = parseOrderMessage(msg);
  if (!p.issues.includes(issue)) { pinnedFailed++; console.log("FAIL: expected " + issue + ", got [" + p.issues.join(",") + "]: " + JSON.stringify(msg)); }
}
// ---- patterns that were once read wrongly, each pinned with the full expected reading ----
const HEAD = "هودي اسود\n07712345678\n";
const PINNED: { why: string; msg: string; province: string; area: string; address: string; flag?: IssueCode }[] = [
  { why: "Green Zone is Baghdad, never Kirkuk's الخضراء (owner confirmed)", msg: HEAD + "المنطقة الخضراء فرع المطعم التركي\n51000", province: "بغداد", area: "المنطقة الخضراء", address: "فرع المطعم التركي" },
  { why: "a colon makes المنطقة a label", msg: HEAD + "المنطقة: الخضراء قرب الجامع\n51000", province: "كركوك", area: "الخضراء", address: "قرب الجامع" },
  { why: "a written province settles it", msg: HEAD + "كركوك المنطقة الخضراء\n51000", province: "كركوك", area: "الخضراء", address: "" },
  { why: "'منطقة X' where X is another province's area must be flagged", msg: HEAD + "منطقة الحرية\nمقابل مدرسة الامل\n63 الف", province: "العمارة ميسان", area: "منطقة الحرية", address: "مقابل مدرسة الامل", flag: "province_ambiguous" },
  { why: "a long distinctive name is not ambiguous because of its last word", msg: HEAD + "ناحية سيد احمد الرفاعي - عمارة 7 شقة 3\n111 الف", province: "العمارة ميسان", area: "ناحية سيد احمد الرفاعي", address: "عمارة 7 شقة 3" },
  { why: "a Latin province is the province; the Arabic name beside it is its area", msg: HEAD + "salahuddin - القادسية - دار 1450\n93 الف", province: "صلاح الدين", area: "القادسية", address: "دار 1450" },
  { why: "the province written twice does not leak into the address", msg: HEAD + "simawa، السماوة، فرع المطعم التركي\n73 الف", province: "السماوة المثنى", area: "السماوة", address: "فرع المطعم التركي" },
  { why: "a city name alone is the province and its main area", msg: HEAD + "الكوت\nدار 1450\n118 الف", province: "الكوت واسط", area: "الكوت", address: "دار 1450" },
  { why: "no orphan منطقة left before a landmark", msg: HEAD + "الناصرية ذي قار منطقة الحي العسكري قرب السيطرة\n27000", province: "الناصرية ذي قار", area: "الحي العسكري", address: "قرب السيطرة" },
  { why: "no orphan منطقة left before a street", msg: HEAD + "العمارة ميسان - منطقة الحي السكني - زقاق 5 دار 12\n127000", province: "العمارة ميسان", area: "الحي السكني", address: "زقاق 5 دار 12" },
];
for (const t of PINNED) {
  const p = parseOrderMessage(t.msg);
  const flagsOk = t.flag ? p.issues.includes(t.flag) : p.issues.length === 0;
  if (p.province !== t.province || p.area !== t.area || p.address !== t.address || !flagsOk || p.price === null || p.phone !== "9647712345678") {
    pinnedFailed++;
    console.log(`FAIL: ${t.why}\n   message ${JSON.stringify(t.msg)}\n   got province=${p.province} area=${p.area} address=${JSON.stringify(p.address)} issues=[${p.issues.join(",")}]`);
  }
}
console.log(`\nhand-written issue checks: ${CLEAN.length} clean + ${MUST_FLAG.length} must-flag + ${PINNED.length} pinned readings, ${pinnedFailed} failed`);

// ---- pass / fail ----
// The fields where a silent mistake costs money or loses the parcel must never be silently wrong.
// The rest have a documented budget of known, unfixed residue (see BUDGET comments).
const BUDGET: Record<Field, number> = {
  price: 0,
  phone: 0,
  phone2: 0,
  province: 0,
  area: 0,
  product: 0,
  type: 0,
  address: 0,
  deliveryNote: 0,
};
let failed = pinnedFailed > 0;
if (after.issues.cleanWithIssues.length) { failed = true; console.log(`FAIL: ${after.issues.cleanWithIssues.length} clean messages came back with a false issue`); }
for (const [code, n] of Object.entries(after.issues.missedByCode)) { failed = true; console.log(`FAIL: ${code} expected but not raised in ${n} messages`); }
for (const f of FIELDS) {
  if (after.counts[f].WRONG > BUDGET[f]) { failed = true; console.log(`FAIL: ${f} silently wrong in ${after.counts[f].WRONG} messages (budget ${BUDGET[f]})`); }
}
console.log(failed ? "\nFAIL" : "\nPASS");
process.exit(failed ? 1 : 0);

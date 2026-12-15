// Checks the delivery files without a database.
//
//   npx tsx tests/orders/delivery-file.ts [path to PrimeUploadSample.xlsx]
//
// The Prime file is written by our own small xlsx writer and read back here by
// ExcelJS, an independent reader, so a mistake in the writer cannot hide.
// Given Prime's sample, the header row is also compared with theirs cell by cell.

import ExcelJS from "exceljs";
import { boxyFormat, buildDeliveryFile, primeFormat, type ExportOrder } from "@/lib/orders/export";
import { GOVERNORATES as STORE_PROVINCES } from "@/lib/shop-order";

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(ok ? "  ok  " : "  FAIL", what);
  if (!ok) failures.push(what);
};

let seed = 20261215;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];

const order = (n: number, over: Partial<ExportOrder> = {}): ExportOrder => ({
  id: `o${n}`,
  number: n,
  type: "DEFAULT",
  customerName: "A",
  phone: "07712345678",
  phone2: null,
  governorate: "بغداد",
  area: "المنصور",
  address: "قرب المول",
  note: null,
  total: 25000,
  items: [{ title: "هودي", subtitle: "أسود", size: "L", qty: 1, price: 25000 }],
  ...over,
});

async function readBack(body: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer);
  return wb.worksheets[0];
}

async function main() {
  // --- hand-written cases ----------------------------------------------------
  const cases: ExportOrder[] = [
    order(1),
    order(2, { customerName: "أحمد خالد", phone2: "07801701601", note: "توصيل صباحا", items: [{ title: "تيشيرت", subtitle: null, size: "XL", qty: 3, price: 15000 }], total: 45000 }),
    order(3, { type: "EXCHANGE", total: 0 }), // collects nothing: must carry the goods' value
    order(4, { type: "EXCHANGE", total: 0, items: [{ title: "x", subtitle: null, size: "M", qty: 1, price: 0 }] }), // no value to declare
    order(5, { total: 0 }), // a normal order can never be free
    order(6, { total: 500 }),
    order(7, { phone: "0771234" }),
    order(8, { governorate: "المريخ" }),
    order(9, { governorate: "نينوى" }),
    order(10, { governorate: "حلبجة", area: null }),
    order(11, { address: "=HYPERLINK(\"http://x\")", note: "a & b < c > \"d\" \u0001" }),
    order(12, { items: [] }),
  ];
  const prime = buildDeliveryFile(cases, primeFormat);
  const included = new Set(prime.includedIds);
  check(["o1", "o2", "o3", "o9", "o10", "o11"].every((id) => included.has(id)) && included.size === 6, "Prime: the six good orders are in the file");
  const why = Object.fromEntries(prime.skipped.map((s) => [s.number, s.problems.join(",")]));
  check(why[4] === "value_missing", "Prime: a zero-amount exchange with no goods value is left out");
  check(why[5] === "price_missing" || why[5] === "price_too_low", "Prime: a normal order with amount 0 is left out");
  check(why[6] === "price_too_low", "Prime: an amount under 1,000 is left out");
  check(why[7] === "phone_invalid", "Prime: a bad phone is left out");
  check(why[8] === "province_unknown", "Prime: an unknown province is left out");
  check(why[12] === "items_missing", "Prime: an order with no items is left out");

  const sheet = await readBack(prime.body);
  const cell = (row: number, col: string) => sheet.getCell(`${col}${row}`).value;
  check(cell(2, "D") === "07712345678", "Prime: the phone keeps its leading zero (11 digits, text)");
  check(cell(2, "H") === 25000 && typeof cell(2, "H") === "number", "Prime: the amount is a number, in full dinars");
  check(cell(2, "C") === "N" && cell(2, "N") === 0, "Prime: a normal order says N and undeclared value 0");
  check(cell(3, "G") === "أحمد خالد" && cell(3, "K") === "07801701601" && cell(3, "B") === 3, "Prime: name, second phone and piece count");
  check(String(cell(3, "A")).includes("توصيل صباحا") && String(cell(3, "A")).includes("XL"), "Prime: notes carry the items and the note");
  check(cell(4, "C") === "Y" && cell(4, "H") === 0 && cell(4, "N") === 25000 && Boolean(cell(4, "M")), "Prime: exchange says Y, amount 0, value 25,000, goods described");
  check(cell(5, "F") === "موصل", "Prime: نينوى is written as موصل");
  check(cell(6, "F") === "السليمانيه" && String(cell(6, "E")).startsWith("حلبجة"), "Prime: Halabja goes under Sulaymaniyah");
  check(cell(7, "E") === "المنصور - =HYPERLINK(\"http://x\")", "Prime: a formula-looking address stays plain text");
  check(sheet.getCell("E7").type !== ExcelJS.ValueType.Formula, "Prime: and is not a formula cell");
  check(cell(7, "L") === "ملابس", "Prime: kind of goods");
  check(cell(8, "A") === null && cell(8, "P") === "بابل الحلة" && cell(8, "Q") === "BBL", "Prime: rows after the orders hold only the province key");
  check(cell(1, "Q") === "مفاتح المحافظات" && cell(2, "P") === "بغداد" && cell(19, "Q") === "AMA", "Prime: province key is in columns P and Q");

  // --- against Prime's own sample -------------------------------------------
  const samplePath = process.argv[2];
  if (samplePath) {
    const sample = new ExcelJS.Workbook();
    await sample.xlsx.readFile(samplePath);
    const theirs = sample.worksheets[0];
    let same = true;
    for (let c = 1; c <= 17; c++) {
      const a = theirs.getRow(1).getCell(c).text;
      const b = sheet.getRow(1).getCell(c).text;
      if (a !== b) {
        same = false;
        console.log(`       column ${c}: theirs ${JSON.stringify(a)} ours ${JSON.stringify(b)}`);
      }
    }
    check(same, "Prime: every header cell equals the sample's, character for character");
    let key = true;
    for (let r = 2; r <= 19; r++) for (const c of ["P", "Q"]) if (theirs.getCell(`${c}${r}`).text !== sheet.getCell(`${c}${r}`).text) key = false;
    check(key, "Prime: the province key equals the sample's");
    const allowed = new Set<string>();
    for (let r = 2; r <= 19; r++) allowed.add(theirs.getCell(`P${r}`).text);
    check(STORE_PROVINCES.every((g) => allowed.has(primeFormat.province(g) ?? "")), "Prime: every province the store offers maps to a name in the sample's list");
    check(sheet.name === theirs.name, "Prime: the sheet has the sample's name");
  } else console.log("  (no sample path given: header comparison skipped)");

  // --- 1,000 random orders ---------------------------------------------------
  const prices = [null, 0, 1, 999, 1000, 25000, 250000, -5, 2.5, Number.NaN];
  const phones = ["07712345678", "9647712345678", "0771234567", "", "abc", "07912345678", "٠٧٧١٢٣٤٥٦٧٨"];
  const provinces = [...STORE_PROVINCES, "", "المريخ", "بابل الحلة", "موصل"];
  const many = Array.from({ length: 1000 }, (_, n) =>
    order(n + 100, {
      type: pick(["DEFAULT", "DEFAULT", "DEFAULT", "EXCHANGE", "RETURN"]),
      total: pick(prices) as number,
      phone: pick(phones),
      governorate: pick(provinces),
      address: pick(["قرب المول", "", " ", "@x", "a,b\"c\r\nd"]),
      items: pick([[], [{ title: "t", subtitle: null, size: "M", qty: pick([1, 2, 5]), price: pick([0, 20000]) }]]),
    }),
  );
  for (const format of [primeFormat, boxyFormat]) {
    const file = buildDeliveryFile(many, format);
    const amountAt = format.id === "prime" ? 7 : 9;
    const byId = new Map(many.map((o) => [o.id, o]));
    let bad = 0;
    file.includedIds.forEach((id, i) => {
      const o = byId.get(id)!;
      const amount = file.rows[i][amountAt];
      const free = o.type !== "DEFAULT" && o.total === 0;
      if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 0) bad++;
      else if (amount < 1000 && !free) bad++; // a normal order is never free or near-free
      else if (!/^07\d{9}$/.test(String(file.rows[i][format.id === "prime" ? 3 : 1]).replace(/^964/, "0"))) bad++;
      else if (format.id === "prime" && amount === 0 && !(Number(file.rows[i][13]) > 0)) bad++;
    });
    check(bad === 0, `${format.name}: 1,000 random orders, no row with a missing, zero or broken amount or phone (${file.includedIds.length} in, ${file.skipped.length} left out)`);
    check(file.includedIds.length + file.skipped.length === many.length, `${format.name}: every order is either in the file or reported`);
  }
  const big = await readBack(buildDeliveryFile(many, primeFormat).body);
  check(big.actualRowCount > 19, "Prime: the 1,000-order file reads back");

  console.log(failures.length ? `\nFAILED: ${failures.length}` : "\nPASS");
  process.exitCode = failures.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

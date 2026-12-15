import { GOVERNORATES } from "@/lib/order-parser";
import { normalizeIraqiPhone } from "@/lib/shop-order";
import { orderProblems, type OrderProblem } from "./rules";
import { buildXlsx, type Cell } from "./xlsx";

// Building the file that goes to the delivery company. Pure: it takes orders
// and returns bytes, so it can be tested without a database.
//
// A delivery company is one DeliveryFormat. To add or switch company, write
// another format object and list it in DELIVERY_FORMATS; nothing else changes.

export type ExportOrder = {
  id: string;
  number: number;
  type: string;
  customerName: string;
  phone: string;
  phone2: string | null;
  governorate: string;
  area: string | null;
  address: string;
  note: string | null;
  total: number;
  items: { title: string; subtitle: string | null; size: string; qty: number; price: number }[];
};

export type DeliveryFormat = {
  id: string;
  name: string;
  fileName: (date: string) => string;
  contentType: string;
  /** The company's own name for a province, or null when it has none. */
  province: (name: string) => string | null;
  /** Anything this company needs beyond the common rules. */
  problems?: (o: ExportOrder) => OrderProblem[];
  /** One row. `province` is already the company's name for it. */
  row: (o: ExportOrder, province: string) => Cell[];
  /** The finished file from the rows of the accepted orders. */
  encode: (rows: Cell[][]) => Uint8Array;
};

// --- shared helpers ----------------------------------------------------------

// Phones are normalised again on the way out (Western digits, one shape), so
// the file is right even if a stored number is not in the usual form.
/** 07XXXXXXXXX */
const local = (phone: string) => normalizeIraqiPhone(phone) ?? "";
/** 9647XXXXXXXXX */
const international = (phone: string) => local(phone).replace(/^0/, "964");

/** The placeholder name the old tool gave every customer; not a real name. */
const realName = (name: string) => (name.trim() === "A" ? "" : name.trim());

export function describeItems(o: ExportOrder): string {
  return o.items
    .map((i) => `${i.title}${i.subtitle ? ` ${i.subtitle}` : ""} ${i.size}${i.qty > 1 ? ` ×${i.qty}` : ""}`)
    .join(" + ");
}

const pieces = (o: ExportOrder) => o.items.reduce((n, i) => n + i.qty, 0);
const goodsValue = (o: ExportOrder) => o.items.reduce((n, i) => n + i.price * i.qty, 0);

// Spelling differences that do not change the word: hamza forms, final ه/ة, ى/ي.
const loose = (s: string) =>
  s.trim().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ");

// Boxy and Prime use the same eighteen province names ("موصل", not "نينوى").
const OFFICIAL_PROVINCE = new Map<string, string>(
  GOVERNORATES.flatMap((g) => [g.ar, ...g.altAr].map((name) => [loose(name), g.ar] as const)),
);
// Both list Halabja under Sulaymaniyah, not as a province.
const HALABJA = loose("حلبجة");
OFFICIAL_PROVINCE.set(HALABJA, "السليمانيه");

const officialProvince = (name: string) => OFFICIAL_PROVINCE.get(loose(name)) ?? null;
const areaOf = (o: ExportOrder) => o.area || (loose(o.governorate) === HALABJA ? "حلبجة" : "");

/**
 * Quote a cell for CSV. A cell starting with = + - or @ is prefixed with a
 * quote mark so a spreadsheet shows it as text instead of running it as a
 * formula (customers type the address and note).
 */
export function csvCell(value: Cell): string {
  let v = value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// --- Prime ------------------------------------------------------------------

// Header texts exactly as in Prime's own PrimeUploadSample.xlsx, line breaks
// and spaces included: their upload may match on them.
const PRIME_HEADERS = [
  "ملاحظات",
  "عدد القطع\r\nأجباري",
  "يحتوي على ارجاع بضاعة؟",
  "هاتف المستلم\r\nأجباري 11 خانة",
  "تفاصيل العنوان\r\nأجباري",
  "شفرة المحافظة\r\nأجباري",
  "أسم المستلم",
  "المبلغ عراقي\r\nكامل بالالاف .\r\nفي حال عدم توفره سيعتبر 0 (وفي هذه الحالة يجب ادخال السعر الغير معلن)",
  "رقم الوصل \r\nفي حال عدم وجود رقم وصل سيتم توليده من النظام",
  "كود الشحنة",
  "هاتف المستلم 2\r\n",
  "نوع البضاعة",
  "وصف البضاعة المسترجعة اوالمستبدلة",
  "السعر الغير معلن (يجب ادخاله في حال كان مبلغ الشحنة صفراً)",
];

// The province key Prime prints beside the sheet (columns P and Q).
const PRIME_KEY: [string, string][] = [
  ["بغداد", "BGD"], ["الناصرية ذي قار", "NAS"], ["ديالى", "DYL"], ["الكوت واسط", "KOT"], ["كربلاء", "KRB"],
  ["دهوك", "DOH"], ["بابل الحلة", "BBL"], ["النجف", "NJF"], ["البصرة", "BAS"], ["اربيل", "ARB"],
  ["كركوك", "KRK"], ["السليمانيه", "SMH"], ["صلاح الدين", "SAH"], ["الانبار", "ANB"], ["السماوة المثنى", "SAM"],
  ["موصل", "MOS"], ["الديوانية", "DWN"], ["العمارة ميسان", "AMA"],
];
const PRIME_PROVINCES = new Set(PRIME_KEY.map(([name]) => name));
const KEY_COLUMN = 15; // P

const takesGoodsBack = (o: ExportOrder) => o.type === "EXCHANGE" || o.type === "RETURN";

/** Prime's upload sheet (PrimeUploadSample.xlsx). */
export const primeFormat: DeliveryFormat = {
  id: "prime",
  name: "Prime",
  fileName: (date) => `prime-orders-${date}.xlsx`,
  contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  province: (name) => {
    const official = officialProvince(name);
    return official && PRIME_PROVINCES.has(official) ? official : null;
  },
  // Prime reads an empty amount as 0, and for a 0 amount demands the value of
  // the goods. An exchange that collects nothing must therefore carry it.
  problems: (o) => (o.total === 0 && goodsValue(o) <= 0 ? ["value_missing"] : []),
  row: (o, province) => [
    [describeItems(o), o.note].filter(Boolean).join(" - "), // A notes
    pieces(o), // B number of pieces
    takesGoodsBack(o) ? "Y" : "N", // C goods come back?
    local(o.phone), // D phone, 11 digits, as text
    [...new Set([areaOf(o), o.address].filter(Boolean))].join(" - "), // E address
    province, // F province
    realName(o.customerName), // G name
    o.total, // H amount in dinars, in full
    "", // I receipt number: Prime creates it
    "", // J shipment code
    o.phone2 ? local(o.phone2) : "", // K second phone
    "ملابس", // L kind of goods
    takesGoodsBack(o) ? describeItems(o) : "", // M what comes back
    o.total === 0 ? goodsValue(o) : 0, // N undeclared value
  ],
  encode: (rows) => {
    const sheet: Cell[][] = [[...PRIME_HEADERS, null, null, "مفاتح المحافظات"], ...rows.map((r) => [...r])];
    // The key sits beside the orders, as in Prime's sample.
    PRIME_KEY.forEach(([name, code], i) => {
      const row = (sheet[i + 1] ??= []);
      while (row.length < KEY_COLUMN) row.push(null);
      row[KEY_COLUMN] = name;
      row[KEY_COLUMN + 1] = code;
    });
    return buildXlsx(sheet);
  },
};

// --- Boxy -------------------------------------------------------------------

const BOXY_HEADERS = [
  "client name", "primary phone number", "secondary phone number", "province", "area", "address",
  "delivery instruction", "merchant order id", "product name", "price", "package size", "is fragile",
  "temperature control", "payment on delivery", "shipment fee by customer", "type",
  "fee_customer_payable", "id_check", "qlue_link_verification",
];

/** Boxy's bulk-upload sheet. Column names and fixed values are theirs. */
export const boxyFormat: DeliveryFormat = {
  id: "boxy",
  name: "Boxy",
  fileName: (date) => `boxy-orders-${date}.csv`,
  contentType: "text/csv; charset=utf-8",
  province: officialProvince,
  row: (o, province) => [
    "A", international(o.phone), o.phone2 ? international(o.phone2) : "", province, areaOf(o), o.address,
    o.note ?? "", o.number, describeItems(o), o.total, "S", "FALSE",
    "FALSE", "TRUE", "False", o.type,
    "", "FALSE", "",
  ],
  // The byte-order mark makes Excel read the Arabic as UTF-8.
  encode: (rows) =>
    new TextEncoder().encode(`﻿${[BOXY_HEADERS, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")}`),
};

/**
 * The companies the Orders page offers, the current one first. Boxy is no
 * longer used (owner's decision, 2026-12-15); its format stays here, tested,
 * in case it is needed again: add it back to this list.
 */
export const DELIVERY_FORMATS: DeliveryFormat[] = [primeFormat];
export const deliveryFormat = (id: string | null | undefined) =>
  DELIVERY_FORMATS.find((f) => f.id === id) ?? DELIVERY_FORMATS[0];

// --- building ---------------------------------------------------------------

export type ExportResult = {
  body: Uint8Array;
  /** The accepted orders' rows, in file order (for checks and tests). */
  rows: Cell[][];
  includedIds: string[];
  skipped: { number: number; problems: OrderProblem[] }[];
};

/**
 * Build the file. An order with any problem is left out and reported, never
 * written with an empty or zero price: the company collects what the file says.
 */
export function buildDeliveryFile(orders: ExportOrder[], format: DeliveryFormat): ExportResult {
  const rows: Cell[][] = [];
  const includedIds: string[] = [];
  const skipped: ExportResult["skipped"] = [];
  for (const o of orders) {
    const problems: OrderProblem[] = [
      ...orderProblems({
        type: o.type,
        total: o.total,
        phone: o.phone,
        governorate: o.governorate,
        // The area alone is enough of an address for a courier.
        address: o.address.trim() || (o.area ?? ""),
        itemCount: o.items.length,
      }),
      ...(format.problems?.(o) ?? []),
    ];
    const province = format.province(o.governorate);
    if (!problems.length && province === null) problems.push("province_unknown");
    if (problems.length || province === null) {
      skipped.push({ number: o.number, problems });
      continue;
    }
    rows.push(format.row(o, province));
    includedIds.push(o.id);
  }
  return { body: format.encode(rows), rows, includedIds, skipped };
}

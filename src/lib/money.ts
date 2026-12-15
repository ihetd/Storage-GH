// Shared money helpers (server and client). Amounts are whole Iraqi dinars.

export const IN_CATEGORIES = ["بيع", "أخرى"];
export const OUT_CATEGORIES = ["شراء بضاعة", "توصيل", "إعلانات", "إيجار", "مواد", "أخرى"];

/** 1250000 -> "1,250,000" (Western digits, thousands comma). */
export function formatIQD(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** Today's date in Baghdad as YYYY-MM-DD. */
export function todayBaghdad(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Baghdad" }).format(new Date());
}

/** "YYYY-MM" -> [first day, first day of next month) as UTC dates. */
export function monthRange(month: string): [Date, Date] {
  const [y, m] = month.split("-").map(Number);
  return [new Date(Date.UTC(y, m - 1, 1)), new Date(Date.UTC(y, m, 1))];
}

export function isMonth(s: string | undefined): s is string {
  return !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

/** YYYY-MM-DD (from a date input) -> UTC midnight Date, or null if invalid. */
export function parseDay(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Partners who may pay an expense from their own pocket. */
export const PARTNERS = ["حسين", "حسن"] as const;

/** Paid 1,000 for each confirmed order he posted in the channel; see lib/orders/commission. */
export const COMMISSION_NAME = "يوسف";

/** Everyone who can have a "X يطلب" card: the partners, then the commission. */
export const OWED_NAMES = [...PARTNERS, COMMISSION_NAME] as const;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits -> 0-9, then keep digits only. */
export function digitsOnly(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");
}

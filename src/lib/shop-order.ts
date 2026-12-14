// Shared by the checkout form (browser) and the order action (server).

export const GOVERNORATES = [
  "بغداد",
  "البصرة",
  "نينوى",
  "أربيل",
  "النجف",
  "كربلاء",
  "بابل",
  "الأنبار",
  "ديالى",
  "ذي قار",
  "ميسان",
  "المثنى",
  "الديوانية",
  "واسط",
  "صلاح الدين",
  "كركوك",
  "دهوك",
  "السليمانية",
  "حلبجة",
] as const;

/** Arabic-Indic and Persian digits to 0-9, so a phone typed either way works. */
export function westernDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Returns 07XXXXXXXXX for a valid Iraqi mobile number, otherwise null. */
export function normalizeIraqiPhone(input: string): string | null {
  let d = westernDigits(input).replace(/\D/g, "");
  if (d.startsWith("00964")) d = d.slice(5);
  else if (d.startsWith("964")) d = d.slice(3);
  if (d.length === 10 && d.startsWith("7")) d = `0${d}`;
  return /^07[3-9]\d{8}$/.test(d) ? d : null;
}

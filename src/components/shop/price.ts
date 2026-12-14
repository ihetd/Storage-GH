/** 25000 -> "25,000 د.ع" (Western digits, as the brand kit requires). */
export function formatPrice(n: number): string {
  return `${Math.round(n).toLocaleString("en-US")} د.ع`;
}

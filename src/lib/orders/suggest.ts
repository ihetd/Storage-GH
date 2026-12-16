// Which stock names look closest to what a message called the product.
// A suggestion only: a person still picks the product and the size.

export type Named = { id: string; name: string };

/** Same spelling for the letters people type interchangeably. */
function plain(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "") // marks and the stretch line
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function words(s: string): string[] {
  return plain(s)
    .split(" ")
    .map((w) => (w.length > 3 && w.startsWith("ال") ? w.slice(2) : w))
    .filter((w) => w.length > 1 && !/^\d+$/.test(w) && !SIZES.has(w));
}

const SIZES = new Set(["xs", "s", "m", "l", "xl", "xxl", "2xl", "3xl", "x"]);

/**
 * The closest stock names for one message, best first.
 * `text` is the product part of the message; several products are joined
 * with " + ". A name is offered only when at least two of its words match
 * (or the message used a single word), so one shared colour is not enough.
 */
export function closestProducts<T extends Named>(text: string | null | undefined, catalog: T[], max = 4): T[] {
  if (!text) return [];
  const names = catalog.map((p) => ({ p, w: new Set(words(p.name)) }));
  // A word that appears in many names says little; a rare one says a lot.
  const seen = new Map<string, number>();
  for (const n of names) for (const w of n.w) seen.set(w, (seen.get(w) ?? 0) + 1);

  const best = new Map<T, number>();
  for (const part of text.split("+")) {
    const asked = [...new Set(words(part))];
    if (asked.length === 0) continue;
    for (const n of names) {
      let hits = 0;
      let score = 0;
      for (const w of asked) {
        if (n.w.has(w)) {
          hits += 1;
          score += 1 / (seen.get(w) ?? 1);
        }
      }
      if (hits === 0 || (hits < 2 && asked.length > 1)) continue;
      // Prefer the name that covers the message and has little left over.
      const total = hits + score - (n.w.size - hits) * 0.1;
      if (total > (best.get(n.p) ?? -Infinity)) best.set(n.p, total);
    }
  }
  return [...best.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name))
    .slice(0, max)
    .map(([p]) => p);
}

// --- telling the colours apart -----------------------------------------------------
//
// Most stock names differ only in their colour word, and in a long list the
// words blur together. A coloured mark in front of the name makes the
// difference visible at a glance (it also shows inside a native dropdown).

const COLOURS: [RegExp, string][] = [
  [/احمر|حمراء|حمره/g, "🔴"],
  [/بنفسجي/g, "🟣"],
  [/ابيض|بيضاء|بيضه/g, "⚪"],
  [/اسود|سوداء|سوده/g, "⚫"],
  [/ازرق/g, "🔵"],
  [/اخضر/g, "🟢"],
  [/برتقالي/g, "🟠"],
  [/ذهبي|اصفر/g, "🟡"],
  [/رصاصي|رمادي/g, "🔘"],
  [/وردي/g, "🌸"],
  [/ناري/g, "🔥"],
];

/** The colour marks for a name, in the order its colour words appear ("" when it names none). */
export function colourMarks(name: string | null | undefined): string {
  if (!name) return "";
  const text = plain(name);
  const found: [number, string][] = [];
  for (const [re, mark] of COLOURS) for (const m of text.matchAll(re)) found.push([m.index, mark]);
  return [...new Set(found.sort((a, b) => a[0] - b[0]).map((f) => f[1]))].join("");
}

/** "🔴 name", or just the name when it has no colour word. */
export function withColour(name: string): string {
  const marks = colourMarks(name);
  return marks ? `${marks} ${name}` : name;
}

// --- one row per product in the message --------------------------------------------

export type AskedLine = { asked: string; size: string | null };

/**
 * The products a message asked for, one entry each, with the size written for
 * it when the message gave exactly one size per product.
 * `productText` joins products with " + "; the delivery note carries the sizes
 * as "المقاس: XL/XL/L".
 */
export function askedLines(productText: string | null | undefined, note: string | null | undefined): AskedLine[] {
  const parts = (productText ?? "")
    .split("+")
    .map((p) => p.trim())
    .filter((p) => words(p).length > 0);
  const sizes = (/المقاس:\s*([A-Za-z0-9/]+)/.exec(note ?? "")?.[1] ?? "").split("/").filter(Boolean);
  return parts.map((asked, i) => ({ asked, size: sizes.length === parts.length ? sizes[i] : null }));
}

/** "2xl" and "XXL" are the same size. */
export function sameSize(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().toUpperCase().replace(/^(\d)XL$/, (_, n: string) => "X".repeat(Number(n)) + "L");
  return norm(a) === norm(b);
}

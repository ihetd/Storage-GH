// Loads the ORIGINAL parser straight out of the Boxy tool's index.html, at test time, and runs
// it in a node:vm sandbox — so the differential test always compares against the real thing,
// never against a copy that could drift.
//
// The page's inline script is full of DOM / Firebase / localStorage code, so rather than stub a
// browser we cut the script down to the parser region: the constants block at the top plus the
// named top-level functions the parser needs.

import { readFileSync } from "node:fs";
import vm from "node:vm";

export const LEGACY_HTML =
  process.env.BOXY_INDEX_HTML || "/Users/ihetd/Boxy Auto Bulk Orders/index.html";

const FUNCTIONS = [
  "normalizeDigits", "escapeRegex", "flexiblePattern", "stripFillers", "matchEnglishGovernorate",
  "looksLikeAddressOrMeta", "getDefaults", "parseMessage", "normAlias", "applyAreaAliases",
  "normalizePhoneField", "normalizeLocation",
];

function extractFunction(script: string, name: string): string {
  const start = script.indexOf("\nfunction " + name + "(");
  if (start < 0) throw new Error(`legacy function ${name} not found in index.html`);
  const lineEnd = script.indexOf("\n", start + 1);
  const firstLine = script.slice(start + 1, lineEnd);
  // one-liner: function x(){ ... }
  if (/\}\s*(\/\/.*)?$/.test(firstLine) && !/\{\s*(\/\/.*)?$/.test(firstLine)) return firstLine;
  // otherwise the body is indented and the function closes with "}" in column 0
  const end = script.indexOf("\n}", lineEnd);
  if (end < 0) throw new Error(`end of legacy function ${name} not found`);
  return script.slice(start + 1, end + 2);
}

export interface Legacy {
  parseMessage(raw: string): Record<string, string>;
  normalizePhoneField(v: unknown): string;
  normalizeLocation(result: { province?: string; area?: string }): void;
  /** replace the learned-alias map the original reads from a global */
  setAreaAliases(map: Record<string, { area: string; province: string }>): void;
}

export function loadLegacy(): Legacy {
  const html = readFileSync(LEGACY_HTML, "utf8");
  // the parser lives in the one inline <script> (the others are external firebase <script src>)
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const script = scripts.find((s) => s.includes("function parseMessage("));
  if (!script) throw new Error("inline parser script not found in " + LEGACY_HTML);

  const constStart = script.indexOf("const HEADERS");
  const constEnd = script.indexOf("/* ====", constStart); // the Firebase config banner
  if (constStart < 0 || constEnd < 0) throw new Error("legacy constants block not found");
  const constants = script.slice(constStart, constEnd);

  const source = [
    constants,
    "let areaAliases = {};",
    ...FUNCTIONS.map((f) => extractFunction(script, f)),
    "globalThis.__legacy = { parseMessage, normalizePhoneField, normalizeLocation, setAreaAliases(m){ areaAliases = m; } };",
  ].join("\n");

  // the only page dependency left: getDefaults() reads the "default type" <select>. With no
  // element the original falls back to "DEFAULT".
  const sandbox: Record<string, unknown> = { document: { getElementById: () => null } };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "index.html#parser" });
  return sandbox.__legacy as Legacy;
}

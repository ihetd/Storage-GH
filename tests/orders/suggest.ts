// Checks the "closest names" suggestion. Run: npx tsx tests/orders/suggest.ts
import { closestProducts } from "@/lib/orders/suggest";

const names = [
  "تشيرت تنين هاف احمر", "تشيرت هاف تنين بنفسجي", "بجامة تنين احمر", "بجامة بوابة بنفسجي", "بجامة بوابة احمر",
  "بجامة بوابة ابيض", "كومبرشن احمر", "كومبرشن ابيض", "كومبرشن نص ردن احمر", "هاف بريث اسود", "Zip Up Hoodie 1",
  "Compression 2", "هاف مفتاح احمر", "بجامة ضوة اسود",
];
const catalog = names.map((name, i) => ({ id: String(i), name }));
const top = (t: string | null) => closestProducts(t, catalog).map((p) => p.name);

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(ok ? "  ok  " : "  FAIL", what);
  if (!ok) failed += 1;
};

check(top("هاف التنين احمر")[0] === "تشيرت تنين هاف احمر", "هاف التنين احمر -> تشيرت تنين هاف احمر first");
check(top("بجامه بوابه بنفسجي M")[0] === "بجامة بوابة بنفسجي", "ه/ة spelling and a size letter do not matter");
check(top("بجامة البوابة احمر")[0] === "بجامة بوابة احمر", "ال is ignored");
check(top("كومبرشن احمر")[0] === "كومبرشن احمر", "the shorter exact name beats the longer one");
check(top("هودي سحاب احمر").length === 0, "one shared colour alone suggests nothing");
check(top("zip up hoodie")[0] === "Zip Up Hoodie 1", "Latin names match without case");
const two = top("هاف التنين احمر + بجامة بوابة ابيض");
check(two.includes("تشيرت تنين هاف احمر") && two.includes("بجامة بوابة ابيض"), "two products in one message both get a suggestion");
check(top(null).length === 0 && top("").length === 0 && top("شي غريب تماما").length === 0, "nothing to go on suggests nothing");
check(top("هاف التنين احمر").length <= 4, "never more than four");

console.log(failed ? `\nFAIL: ${failed}` : "\nPASS");
process.exit(failed ? 1 : 0);

// Checks the "closest names" suggestion. Run: npx tsx tests/orders/suggest.ts
import { askedLines, closestProducts, colourMarks, sameSize, withColour } from "@/lib/orders/suggest";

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

// One row per product, each with its own size and colour mark.
const rows = askedLines("بجامه بوابه بنفسجي + بجامه بوابه احمر + هودي سحاب بنفسجي", "المقاس: XL/XL/L - طول 182 وزن 107");
check(rows.length === 3 && rows.map((r) => r.size).join() === "XL,XL,L", "three products give three rows, each with its own size");
check(askedLines("كومبرشن ابيض + -", "المقاس: L").length === 1, "a stray dash is not a product");
check(askedLines("هودي احمر + هودي ابيض", "المقاس: L").every((r) => r.size === null), "one size for two products is not guessed onto either");
check(askedLines(null, null).length === 0, "no product text gives no rows");
check(colourMarks("كومبرشن نص ردن احمر وابيض") === "🔴⚪" && colourMarks("هاف جمجمة ابيض واحمر") === "⚪🔴", "two colours are marked in the order they are written");
check(colourMarks("بجامة عنكبوت بيضة") === "⚪" && colourMarks("Pants 11") === "", "feminine spellings count, and a name with no colour gets no mark");
check(withColour("هودي سحاب بنفسجي") === "🟣 هودي سحاب بنفسجي", "the mark goes in front of the name");
check(sameSize("2xl", "XXL") && sameSize(" m", "M") && !sameSize("xl", "XXL"), "2XL and XXL are the same size; XL is not");

console.log(failed ? `\nFAIL: ${failed}` : "\nPASS");
process.exit(failed ? 1 : 0);

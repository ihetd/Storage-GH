// 1,000 random order scenarios against the local database, checking after
// every batch that stock and orders still agree.
//
//   npx tsx tests/orders/stress.ts [seed] [rounds]   (10 scenarios a round, 100 rounds by default)
//
// It refuses to run against anything but a local database, and works only on
// products it creates itself (named "FUZZ …"), which it removes at the end.

import { prisma } from "@/lib/prisma";
import { boxyFormat, buildDeliveryFile, primeFormat } from "@/lib/orders/export";
import { orderProblems } from "@/lib/orders/rules";
import { changeStatus, confirmDraft, editOrder, createDraft, returnPart, type DraftInput } from "@/lib/orders/service";
import { claimForExport } from "@/lib/orders/sales";
import { BusyError } from "@/lib/orders/stock";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.error("Refusing to run: DATABASE_URL is not a local database.");
  process.exit(2);
}

// Small seeded generator, so a failing run can be repeated exactly.
let seed = Number(process.argv[2] ?? 20261215);
if (!Number.isInteger(seed) || seed < 0) {
  // A seed that is not a number would make every random choice "undefined"
  // and the run would pass without testing anything.
  console.error(`Not a seed: "${process.argv[2]}". Usage: npx tsx tests/orders/stress.ts [seed]`);
  process.exit(2);
}
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const ROUNDS = Number(process.argv[3] ?? 100);
if (!Number.isInteger(ROUNDS) || ROUNDS < 1) {
  console.error("Rounds must be a whole number.");
  process.exit(2);
}
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

const failures: string[] = [];
const fail = (m: string) => {
  if (failures.length < 30) failures.push(m);
};

const CHAT = BigInt(-1009990001);
let messageId = 1;

function draft(overrides: Partial<DraftInput> = {}): DraftInput {
  return {
    source: "TELEGRAM",
    rawMessage: "fuzz",
    phone: "9647712345678",
    phone2: null,
    province: "بغداد",
    area: "المنصور",
    address: "قرب المول",
    note: null,
    productText: "هودي",
    price: 25000,
    type: "DEFAULT",
    issues: [],
    telegram: { chatId: CHAT, messageId: messageId++ },
    ...overrides,
  };
}

async function main() {
  await cleanup();
  const user = await prisma.user.findFirstOrThrow({ select: { id: true } });
  const category = await prisma.category.create({ data: { name: `FUZZ ${Date.now()}` } });
  const START = 40;
  const variantIds: string[] = [];
  for (let p = 0; p < 4; p++) {
    const product = await prisma.product.create({
      data: {
        name: `FUZZ product ${p}`,
        categoryId: category.id,
        variants: { create: ["S", "M", "L"].map((label, i) => ({ label, sortOrder: i, quantity: START })) },
      },
      include: { variants: true },
    });
    variantIds.push(...product.variants.map((v) => v.id));
  }

  const goodFields = { phone: "07712345678", governorate: "بغداد", address: "قرب المول", type: "DEFAULT" };
  let scenarios = 0;
  const count: Record<string, number> = {};
  const tally = (k: string) => (count[k] = (count[k] ?? 0) + 1);

  // Sending orders out enters them in Money. Being told "busy" is allowed; anything else is not.
  const exportNow = async (ids: string[]) => {
    try {
      await claimForExport(ids, user.id);
    } catch (e) {
      if (!(e instanceof BusyError)) throw e;
    }
  };
  const exportAll = async () => exportNow((await prisma.order.findMany({ where: { telegramChatId: CHAT, status: "CONFIRMED", exportedAt: null }, select: { id: true } })).map((o) => o.id));
  let exported = 0;

  for (let round = 0; round < ROUNDS; round++) {
    // Every so often everything still open comes back, so the shelf never runs dry.
    if (round % 15 === 14) {
      const open = await prisma.order.findMany({ where: { telegramChatId: CHAT, status: "CONFIRMED" }, select: { id: true } });
      for (const o of open) await changeStatus(o.id, pick(["CANCELLED", "RETURNED"] as const));
    }
    // Ten scenarios run at the same moment, to provoke races, while two
    // people press Export in the middle of them.
    await Promise.all([
      exportAll(),
      exportAll(),
      ...Array.from({ length: 10 }, async () => {
        scenarios++;
        const kind = pick(["confirm", "confirm", "confirm", "double-confirm", "bad", "duplicate", "cancel", "double-cancel", "oversell", "draft-cancel", "edit", "edit", "edit-race", "edit-bad", "part", "part", "part-race"]);
        tally(kind);
        const items = Array.from({ length: int(1, 3) }, () => ({ variantId: pick(variantIds), qty: int(1, 3) }));

        if (kind === "duplicate") {
          const d = draft();
          const [a, b, c] = await Promise.all([createDraft(d), createDraft(d), createDraft(d)]);
          if (new Set([a.id, b.id, c.id]).size !== 1) fail("the same Telegram message became more than one order");
          if ([a, b, c].filter((x) => x.created).length !== 1) fail("duplicate delivery: 'created' was not true exactly once");
          return;
        }

        const { id } = await createDraft(draft());

        if (kind === "bad") {
          const bad = pick([
            { ...goodFields, price: null },
            { ...goodFields, price: 0 },
            { ...goodFields, price: 500 },
            { ...goodFields, price: 25000, phone: "12345" },
            { ...goodFields, price: 25000, governorate: " " },
            { ...goodFields, price: 25000, address: "" },
          ]);
          const res = await confirmDraft(id, { ...bad, items }, user.id);
          if (res.ok) fail(`a bad order was confirmed: ${JSON.stringify(bad)}`);
          const none = await confirmDraft(id, { ...goodFields, price: 25000, items: [] }, user.id);
          if (none.ok) fail("an order with no items was confirmed");
          return;
        }

        if (kind === "draft-cancel") {
          const res = await changeStatus(id, "CANCELLED");
          if (!res.ok) fail("could not cancel a draft");
          const again = await confirmDraft(id, { ...goodFields, price: 25000, items }, user.id);
          if (again.ok) fail("a cancelled draft was confirmed");
          return;
        }

        if (kind === "oversell") {
          const res = await confirmDraft(id, { ...goodFields, price: 25000, items: [{ variantId: pick(variantIds), qty: 50 }] }, user.id);
          if (res.ok) fail("an order for more than the shelf holds was confirmed");
          const o = await prisma.order.findUniqueOrThrow({ where: { id }, select: { status: true, stockTaken: true } });
          if (o.status !== "DRAFT" || o.stockTaken) fail("a failed confirm left the order changed");
          return;
        }

        if (kind === "double-confirm") {
          const input = { ...goodFields, price: 30000, items };
          const results = await Promise.all([confirmDraft(id, input, user.id), confirmDraft(id, input, user.id), confirmDraft(id, input, user.id)]);
          if (results.filter((r) => r.ok).length > 1) fail("one draft was confirmed more than once");
          return;
        }

        const res = await confirmDraft(id, { ...goodFields, price: int(5, 90) * 1000, items }, user.id);
        if (!res.ok) return; // legitimately sold out
        // Half of them have already gone out in a file before anything else happens.
        if (rnd() < 0.5) {
          await exportNow([id]);
          exported++;
        }
        if (kind === "edit" || kind === "edit-race" || kind === "edit-bad") {
          const who = { id: user.id, name: "stress" };
          const before = await prisma.order.findUniqueOrThrow({ where: { id }, select: { number: true, total: true, phone: true } });
          const newItems = Array.from({ length: int(1, 3) }, () => ({ variantId: pick(variantIds), qty: int(1, 3) }));
          if (kind === "edit-bad") {
            const bad = pick([
              { ...goodFields, price: null, items: newItems },
              { ...goodFields, price: 500, items: newItems },
              { ...goodFields, price: 25000, phone: "12345", items: newItems },
              { ...goodFields, price: 25000, governorate: "nowhere", items: newItems },
              { ...goodFields, price: 25000, items: [] },
              { ...goodFields, price: 25000, items: [{ variantId: pick(variantIds), qty: 50 }] },
            ]);
            const r = await editOrder(id, bad, who);
            if (r.ok) fail(`a bad edit was saved: ${JSON.stringify(bad)}`);
            const after = await prisma.order.findUniqueOrThrow({ where: { id }, select: { total: true, phone: true, _count: { select: { changes: true } } } });
            if (after.total !== before.total || after.phone !== before.phone || after._count.changes) fail("a refused edit left the order changed");
            return;
          }
          const edit = { ...goodFields, phone: "07809998877", address: "شارع جديد", customerName: "علي", price: int(5, 90) * 1000, items: newItems };
          if (kind === "edit-race") {
            // An edit, a second edit and a cancel at the same moment: whatever
            // order they land in, the shelf must still match the orders.
            await Promise.all([editOrder(id, edit, who), editOrder(id, { ...edit, items }, who), changeStatus(id, "CANCELLED")]);
            const late = await editOrder(id, edit, who);
            if (late.ok) fail("a cancelled order was edited");
            return;
          }
          const r = await editOrder(id, edit, who);
          if (!r.ok) return; // legitimately sold out
          const after = await prisma.order.findUniqueOrThrow({
            where: { id },
            select: { number: true, total: true, phone: true, status: true, changes: { select: { changes: true } } },
          });
          if (after.number !== before.number) fail("an edit changed the order number");
          if (after.status !== "CONFIRMED") fail("an edit changed the order status");
          if (after.total !== edit.price || after.phone !== edit.phone) fail("an edit was reported saved but the order does not hold it");
          if (after.changes.length !== 1) fail(`an edit wrote ${after.changes.length} change records instead of 1`);
          const same = await editOrder(id, edit, who);
          if (!same.ok || same.changes.length) fail("saving the same values again was recorded as a change");
          return;
        }
        if (kind === "part" || kind === "part-race") {
          // Some pieces come back while the rest stay on the order.
          const who = { id: user.id, name: "stress" };
          const rows = await prisma.orderItem.findMany({ where: { orderId: id } });
          const pieces = rows.reduce((a, i) => a + i.qty, 0);
          const one = pick(rows);
          if (kind === "part-race") {
            // Two partial returns, an edit and a full return at once: the shelf must still match.
            await Promise.all([
              returnPart(id, [{ itemId: one.id, qty: 1 }], null, who),
              returnPart(id, [{ itemId: one.id, qty: 1 }], 20000, who),
              editOrder(id, { ...goodFields, customerName: "علي", price: 30000, items }, who),
              changeStatus(id, "RETURNED"),
            ]);
            const late = await returnPart(id, [{ itemId: one.id, qty: 1 }], null, who);
            if (late.ok) fail("pieces were returned from an order that was already returned");
            return;
          }
          const tooMany = await returnPart(id, [{ itemId: one.id, qty: one.qty + 1 }], null, who);
          if (tooMany.ok) fail("more pieces came back than the order held");
          const all = await returnPart(id, rows.map((i) => ({ itemId: i.id, qty: i.qty })), null, who);
          if (all.ok) fail("a partial return took every piece");
          const r = await returnPart(id, [{ itemId: one.id, qty: 1 }], pick([null, 20000]), who);
          if (pieces === 1 ? r.ok : !r.ok) fail(`a partial return of 1 from ${pieces} pieces gave ok=${r.ok}`);
          const after = await prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
          const left = after.items.reduce((a, i) => a + i.qty, 0);
          if (left !== (r.ok ? pieces - 1 : pieces)) fail(`after a partial return the order holds ${left} of ${pieces}`);
          if (after.status !== "CONFIRMED" || after.stockReturned) fail("a partial return closed the order");
          if (after.subtotal + after.deliveryFee !== after.total) fail("products + delivery no longer add up to the collected amount");
          return;
        }
        if (kind === "cancel") {
          const c = await changeStatus(id, pick(["CANCELLED", "RETURNED"] as const));
          if (!c.ok) fail("could not cancel a confirmed order");
        } else if (kind === "double-cancel") {
          await Promise.all([changeStatus(id, "CANCELLED"), changeStatus(id, "RETURNED"), changeStatus(id, "CANCELLED")]);
          const back = await changeStatus(id, "CONFIRMED");
          if (back.ok) fail("a cancelled order was re-opened after its stock went back");
        }
      }),
    ]);

    // --- Money must agree with the orders after every round -----------------
    const sold = ["CONFIRMED", "SHIPPED", "DELIVERED"];
    const mine = await prisma.order.findMany({ where: { telegramChatId: CHAT, OR: [{ salesEntryId: { not: null } }, { exportedAt: { not: null } }, { salesAmount: { not: 0 } }] }, select: { number: true, status: true, subtotal: true, total: true, deliveryFee: true, salesAmount: true, salesEntryId: true } });
    const perEntry = new Map<string, number>();
    for (const o of mine) {
      const want = sold.includes(o.status) ? o.subtotal : 0;
      if (o.salesAmount !== want) fail(`round ${round}: order ${o.number} (${o.status}) holds ${o.salesAmount} in Money, should be ${want}`);
      if (want && want !== o.total - o.deliveryFee) fail(`order ${o.number}: Money amount is not total less delivery`);
      if (o.salesAmount && !o.salesEntryId) fail(`order ${o.number} counts money with no Money row`);
      if (o.salesEntryId) perEntry.set(o.salesEntryId, (perEntry.get(o.salesEntryId) ?? 0) + o.salesAmount);
    }
    const rows = await prisma.moneyEntry.findMany({ where: { id: { in: [...perEntry.keys()] } }, select: { id: true, amount: true, deletedAt: true, direction: true, note: true } });
    if (rows.length !== perEntry.size) fail("an order points at a Money row that does not exist");
    for (const r of rows) {
      const sum = perEntry.get(r.id) ?? 0;
      if (r.direction !== "IN") fail("a sales row is not money in");
      if (r.deletedAt ? sum !== 0 : r.amount !== sum) fail(`round ${round}: Money row holds ${r.deletedAt ? "nothing (removed)" : r.amount}, its orders add up to ${sum}`);
      if (!r.deletedAt && sum === 0) fail("an empty sales row was left in Money");
    }
    if (rows.filter((r) => !r.deletedAt).length > 1) fail("more than one open sales row for the same day");

    // --- the books must balance after every round ---------------------------
    const [variants, held] = await Promise.all([
      prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, quantity: true } }),
      prisma.orderItem.groupBy({
        by: ["productVariantId"],
        where: { productVariantId: { in: variantIds }, order: { stockTaken: true, stockReturned: false } },
        _sum: { qty: true },
      }),
    ]);
    const heldBy = new Map(held.map((h) => [h.productVariantId, h._sum.qty ?? 0]));
    for (const v of variants) {
      if (v.quantity < 0) fail(`stock went negative (${v.quantity})`);
      const expected = START - (heldBy.get(v.id) ?? 0);
      if (v.quantity !== expected) fail(`round ${round}: shelf says ${v.quantity}, orders say ${expected}`);
    }
  }

  // Every stock movement must be written down, and add up.
  const moves = await prisma.stockAdjustment.groupBy({ by: ["productVariantId"], where: { productVariantId: { in: variantIds } }, _sum: { delta: true } });
  const final = await prisma.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, quantity: true } });
  for (const v of final) {
    const sum = moves.find((m) => m.productVariantId === v.id)?._sum.delta ?? 0;
    if (START + sum !== v.quantity) fail(`history does not add up: start ${START} + moves ${sum} != ${v.quantity}`);
  }

  // No order may be both untouched and holding stock, or returned without having taken.
  const odd = await prisma.order.count({
    where: { telegramChatId: CHAT, OR: [{ status: "DRAFT", stockTaken: true }, { stockReturned: true, stockTaken: false }, { status: "CONFIRMED", stockTaken: false }] },
  });
  if (odd) fail(`${odd} orders are in an impossible state`);

  // The export must contain every confirmed order and nothing with a problem.
  const confirmed = await prisma.order.findMany({
    where: { telegramChatId: CHAT, status: "CONFIRMED" },
    select: { id: true, number: true, type: true, customerName: true, phone: true, phone2: true, governorate: true, area: true, address: true, note: true, total: true, items: { select: { title: true, subtitle: true, size: true, qty: true, price: true } } },
  });
  // Column of the amount to collect in each company's file.
  const PRICE_COLUMN: Record<string, number> = { prime: 7, boxy: 9 };
  for (const format of [primeFormat, boxyFormat]) {
    const file = buildDeliveryFile(confirmed, format);
    for (const row of file.rows) {
      const price = row[PRICE_COLUMN[format.id]];
      if (!(typeof price === "number" && price >= 1000)) fail(`${format.name}: the file holds a row with price "${price}"`);
    }
    if (file.skipped.length) fail(`${format.name}: ${file.skipped.length} confirmed orders failed the export check`);
    if (file.includedIds.length !== confirmed.length) fail(`${format.name}: the export dropped a confirmed order`);
  }

  await cleanup();
  console.log(`scenarios: ${scenarios}`, JSON.stringify(count));
  console.log(`confirmed orders checked in export: ${confirmed.length}; sent out one by one: ${exported}`);
  if (failures.length) {
    console.log(`FAILED (${failures.length}):`);
    for (const f of failures) console.log(" -", f);
    process.exitCode = 1;
  } else console.log("PASS: stock, history, order states, export and Money all agree.");
}

async function cleanup() {
  const rows = await prisma.order.findMany({ where: { telegramChatId: CHAT, salesEntryId: { not: null } }, select: { salesEntryId: true }, distinct: ["salesEntryId"] });
  await prisma.moneyEntry.deleteMany({ where: { id: { in: rows.map((r) => r.salesEntryId!) }, autoKey: { startsWith: "sales:" } } });
  await prisma.order.deleteMany({ where: { telegramChatId: CHAT } });
  await prisma.product.deleteMany({ where: { name: { startsWith: "FUZZ product" } } });
  await prisma.category.deleteMany({ where: { name: { startsWith: "FUZZ " } } });
}

// A second set of checks that needs no database: the rules themselves.
function ruleChecks() {
  const base = { type: "DEFAULT", total: 25000, phone: "07712345678", governorate: "بغداد", address: "x", itemCount: 1 };
  const expectBad = [{ total: null }, { total: 0 }, { total: 999 }, { total: -5 }, { total: 2.5 }, { phone: "" }, { phone: "0771234567" }, { governorate: "" }, { address: " " }, { itemCount: 0 }];
  for (const e of expectBad) if (!orderProblems({ ...base, ...e }).length) fail(`rule accepted ${JSON.stringify(e)}`);
  if (orderProblems(base).length) fail("rule rejected a good order");
  if (orderProblems({ ...base, type: "EXCHANGE", total: 0 }).length) fail("rule rejected a zero-price exchange");
}

ruleChecks();
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

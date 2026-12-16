import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireMoneyAccess } from "@/lib/rbac";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import {
  IN_CATEGORIES,
  OUT_CATEGORIES,
  dayKey,
  formatIQD,
  isMonth,
  monthRange,
  OWED_NAMES,
  todayBaghdad,
} from "@/lib/money";
import { EntryRow, OpeningBalanceForm, QuickAdd, RepayButton } from "./money-forms";

export const metadata = { title: "Money · GymHood Storage" };

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Up to six categories typed before, most used first, after the defaults. */
function categoryChoices(defaults: string[], used: { category: string; _count: number }[]) {
  const extra = used
    .filter((u) => !defaults.includes(u.category))
    .sort((a, b) => b._count - a._count)
    .slice(0, 6)
    .map((u) => u.category);
  return [...defaults, ...extra];
}

export default async function MoneyPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  // Only the account granted Money access — not every admin.
  await requireMoneyAccess();

  const today = todayBaghdad();
  const { month: rawMonth } = await searchParams;
  const month = isMonth(rawMonth) ? rawMonth : today.slice(0, 7);
  const [from, to] = monthRange(month);

  const settings = await prisma.moneySettings.findUnique({ where: { id: "main" } });
  const openingDate = settings?.openingDate ?? null;
  const live = { deletedAt: null };

  const since = openingDate ? { gte: openingDate } : undefined;
  const [balanceRows, repaidSum, owedList, repaidInMonth, entries, usedIn, usedOut] = await Promise.all([
    // Shop cash: money in + money out the shop itself paid.
    prisma.moneyEntry.groupBy({
      by: ["direction"],
      where: { ...live, paidBy: null, ...(since ? { date: since } : {}) },
      _sum: { amount: true },
    }),
    // A partner's expense leaves the cash on the day he is paid back.
    // Repayments to partners leave the cash on their own day.
    prisma.moneyRepayment.aggregate({
      where: { entry: live, ...(since ? { date: since } : {}) },
      _sum: { amount: true },
    }),
    prisma.moneyEntry.findMany({
      where: { ...live, paidBy: { not: null }, repaidAt: null },
      orderBy: { date: "asc" },
      include: { repayments: { select: { amount: true } } },
    }),
    prisma.moneyRepayment.findMany({
      where: { entry: live, date: { gte: from, lt: to } },
      include: { entry: { select: { category: true } } },
    }),
    prisma.moneyEntry.findMany({
      where: { ...live, date: { gte: from, lt: to } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    prisma.moneyEntry.groupBy({ by: ["category"], where: { ...live, direction: "IN" }, _count: true }),
    prisma.moneyEntry.groupBy({ by: ["category"], where: { ...live, direction: "OUT" }, _count: true }),
  ]);

  const sumOf = (d: "IN" | "OUT") =>
    balanceRows.find((r) => r.direction === d)?._sum.amount ?? 0;
  const balance =
    (settings?.openingBalance ?? 0) + sumOf("IN") - sumOf("OUT") - (repaidSum._sum.amount ?? 0);

  // What is still owed on each expense = its amount minus repayments so far.
  const owedRows = owedList.map((e) => ({
    ...e,
    left: e.amount - e.repayments.reduce((a, r) => a + r.amount, 0),
  }));
  const owed = OWED_NAMES.map((name) => {
    const rows = owedRows.filter((e) => e.paidBy === name && e.left > 0);
    return { name, total: rows.reduce((a, e) => a + e.left, 0), entries: rows };
  }).filter((o) => o.total > 0);

  const monthIn = entries.filter((e) => e.direction === "IN").reduce((a, e) => a + e.amount, 0);
  // Month out = shop-paid entries dated this month + partner entries repaid
  // this month (the Tshabuk rule). Category totals use the same rows.
  const outRows = [
    ...entries.filter((e) => e.direction === "OUT" && !e.paidBy),
    ...repaidInMonth.map((r) => ({ direction: "OUT" as const, amount: r.amount, category: r.entry.category })),
  ];
  const monthOut = outRows.reduce((a, e) => a + e.amount, 0);

  const byCategory = new Map<string, { in: number; out: number }>();
  for (const e of [...entries.filter((x) => x.direction === "IN"), ...outRows]) {
    const row = byCategory.get(e.category) ?? { in: 0, out: 0 };
    if (e.direction === "IN") row.in += e.amount;
    else row.out += e.amount;
    byCategory.set(e.category, row);
  }

  const days = new Map<string, typeof entries>();
  for (const e of entries) {
    const k = dayKey(e.date);
    days.set(k, [...(days.get(k) ?? []), e]);
  }

  const inChoices = categoryChoices(IN_CATEGORIES, usedIn);
  const outChoices = categoryChoices(OUT_CATEGORIES, usedOut);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <PageHeader title="Money" />
        <div className="mt-1 flex shrink-0 gap-2">
          <Link href="/money/profit" className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-gold ring-1 ring-edge hover:bg-raised">
            Profit
          </Link>
          <Link href="/money/report" className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-gold ring-1 ring-edge hover:bg-raised">
            <span className="sm:hidden">Report</span>
            <span className="hidden sm:inline">Monthly report</span>
          </Link>
        </div>
      </div>

      <Card>
        <div className="eyebrow">Cash balance</div>
        <div data-testid="cash-balance" className="mt-2 text-5xl font-light leading-none text-gold tabular-nums">
          {formatIQD(balance)} <span className="text-base text-cream/60">د.ع</span>
        </div>
        <p className="mt-1 text-xs text-cream/55">
          {openingDate
            ? `Opening ${formatIQD(settings!.openingBalance)} on ${dayKey(openingDate)}, plus everything since.`
            : "Set the opening balance below once you have counted the cash."}
        </p>
      </Card>

      <QuickAdd inChoices={inChoices} outChoices={outChoices} today={today} />

      {owed.map((o) => (
        <section key={o.name} data-testid={`owed-${o.name}`}>
        <Card>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold text-cream">{o.name} يطلب</h2>
            <span className="font-semibold tabular-nums text-gold">{formatIQD(o.total)} د.ع</span>
          </div>
          <ul className="mt-3 divide-y divide-edge/60 text-sm">
            {o.entries.map((e) => (
              <li key={e.id} className="space-y-1.5 py-3">
                <div className="flex items-start justify-between gap-3">
                  <span dir="auto" className="min-w-0 break-words font-medium text-cream">{e.category}</span>
                  <span className="shrink-0 text-right font-semibold tabular-nums text-gold">
                    {formatIQD(e.left)}
                    {e.left !== e.amount ? (
                      <span className="block text-[11px] font-normal text-cream/55">من {formatIQD(e.amount)}</span>
                    ) : null}
                  </span>
                </div>
                {e.note ? (
                  <p dir="auto" className="whitespace-pre-wrap break-words text-sm text-cream/75">{e.note}</p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-cream/50">{dayKey(e.date)}</span>
                  <RepayButton id={e.id} left={e.left} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
        </section>
      ))}


      <Card>
        <div className="mb-4 flex items-center justify-between gap-2">
          <Link href={`/money?month=${shiftMonth(month, -1)}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-3 text-sm text-cream/70 hover:bg-raised" aria-label="Previous month">
            ←
          </Link>
          <h2 className="text-sm font-semibold text-cream">{monthLabel(month)}</h2>
          <Link href={`/money?month=${shiftMonth(month, 1)}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-3 text-sm text-cream/70 hover:bg-raised" aria-label="Next month">
            →
          </Link>
        </div>

        <dl className="grid grid-cols-3 gap-3 text-center">
          <div>
            <dt className="text-xs text-cream/60">In</dt>
            <dd className="font-semibold tabular-nums text-ok">+{formatIQD(monthIn)}</dd>
          </div>
          <div>
            <dt className="text-xs text-cream/60">Out</dt>
            <dd className="font-semibold tabular-nums text-danger">−{formatIQD(monthOut)}</dd>
          </div>
          <div>
            <dt className="text-xs text-cream/60">Net</dt>
            <dd className="font-semibold tabular-nums text-cream">
              {monthIn - monthOut < 0 ? "−" : "+"}
              {formatIQD(Math.abs(monthIn - monthOut))}
            </dd>
          </div>
        </dl>

        {byCategory.size > 0 ? (
          <ul data-testid="month-categories" className="mt-4 divide-y divide-edge/60 border-t border-edge/60 text-sm">
            {[...byCategory.entries()].map(([cat, v]) => (
              <li key={cat} className="flex justify-between gap-3 py-2">
                <span dir="auto" className="text-cream/80">{cat}</span>
                <span className="tabular-nums text-cream/70">
                  {v.in ? `+${formatIQD(v.in)}` : ""} {v.out ? `−${formatIQD(v.out)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      {entries.length === 0 ? (
        <EmptyState>No money recorded in {monthLabel(month)}.</EmptyState>
      ) : (
        [...days.entries()].map(([day, list]) => (
          <section key={day}>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-cream/55">{day}</h3>
            <Card className="p-0">
              <ul className="divide-y divide-edge/60">
                {list.map((e) => (
                  <EntryRow
                    key={e.id}
                    today={today}
                    categories={e.direction === "IN" ? inChoices : outChoices}
                    entry={{
                      id: e.id,
                      direction: e.direction,
                      amount: e.amount,
                      category: e.category,
                      note: e.note,
                      date: dayKey(e.date),
                      paidBy: e.paidBy,
                      repaid: !!e.repaidAt,
                    }}
                  />
                ))}
              </ul>
            </Card>
          </section>
        ))
      )}

      <details className="group rounded-xl border border-edge bg-surface">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-cream">
          Opening balance
          <span className="text-cream/50 transition group-open:rotate-180">⌄</span>
        </summary>
        <div className="border-t border-edge p-4">
          <OpeningBalanceForm
            openingBalance={settings?.openingBalance ?? 0}
            openingDate={openingDate ? dayKey(openingDate) : ""}
          />
        </div>
      </details>
    </div>
  );
}

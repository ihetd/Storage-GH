import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireMoneyAccess } from "@/lib/rbac";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { formatIQD, todayBaghdad } from "@/lib/money";

export const metadata = { title: "Monthly report · GymHood Storage" };

type Row = { month: string; amount: bigint | number };

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function MoneyReportPage() {
  await requireMoneyAccess();

  // Same rules as the Money page: money in counts on its date; money out the
  // shop paid counts on its date; a partner's expense counts when (and as
  // much as) he is paid back.
  const [ins, outs, repaid] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT to_char("date", 'YYYY-MM') AS month, SUM("amount") AS amount
      FROM "MoneyEntry"
      WHERE "deletedAt" IS NULL AND "direction" = 'IN'
      GROUP BY 1`,
    prisma.$queryRaw<Row[]>`
      SELECT to_char("date", 'YYYY-MM') AS month, SUM("amount") AS amount
      FROM "MoneyEntry"
      WHERE "deletedAt" IS NULL AND "direction" = 'OUT' AND "paidBy" IS NULL
      GROUP BY 1`,
    prisma.$queryRaw<Row[]>`
      SELECT to_char(r."date", 'YYYY-MM') AS month, SUM(r."amount") AS amount
      FROM "MoneyRepayment" r JOIN "MoneyEntry" e ON e."id" = r."entryId"
      WHERE e."deletedAt" IS NULL
      GROUP BY 1`,
  ]);

  const months = new Map<string, { in: number; out: number }>();
  const add = (rows: Row[], key: "in" | "out") => {
    for (const r of rows) {
      const m = months.get(r.month) ?? { in: 0, out: 0 };
      m[key] += Number(r.amount);
      months.set(r.month, m);
    }
  };
  add(ins, "in");
  add(outs, "out");
  add(repaid, "out");

  const thisMonth = todayBaghdad().slice(0, 7);
  const rows = [...months.entries()]
    .filter(([m]) => m <= thisMonth)
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .slice(0, 12)
    .map(([month, v]) => ({ month, ...v, profit: v.in - v.out }));

  const max = Math.max(1, ...rows.flatMap((r) => [r.in, r.out]));
  const total = rows.reduce(
    (a, r) => ({ in: a.in + r.in, out: a.out + r.out }),
    { in: 0, out: 0 },
  );
  const sign = (n: number) => (n < 0 ? "−" : "+");

  return (
    <div className="space-y-6">
      <Link href="/money" className="inline-flex min-h-10 items-center text-sm text-cream/70 hover:text-cream">
        ← Money
      </Link>
      <PageHeader title="Monthly report" description="Money in, out and profit for each month. Amounts in د.ع." />

      {rows.length === 0 ? (
        <EmptyState>No money recorded yet.</EmptyState>
      ) : (
        <>
          <Card>
            <div className="text-xs uppercase tracking-wide text-cream/60">
              Last {rows.length} {rows.length === 1 ? "month" : "months"}
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-center">
              <div>
                <dt className="text-xs text-cream/60">In</dt>
                <dd className="font-semibold tabular-nums text-ok">+{formatIQD(total.in)}</dd>
              </div>
              <div>
                <dt className="text-xs text-cream/60">Out</dt>
                <dd className="font-semibold tabular-nums text-danger">−{formatIQD(total.out)}</dd>
              </div>
              <div>
                <dt className="text-xs text-cream/60">Profit</dt>
                <dd className="font-semibold tabular-nums text-gold">
                  {sign(total.in - total.out)}
                  {formatIQD(Math.abs(total.in - total.out))}
                </dd>
              </div>
            </dl>
          </Card>

          <ul className="space-y-3">
            {rows.map((r, i) => {
              const prev = rows[i + 1];
              const change = prev ? r.profit - prev.profit : null;
              return (
                <li key={r.month}>
                  <Card>
                    <div className="flex items-baseline justify-between gap-3">
                      <Link href={`/money?month=${r.month}`} className="inline-flex min-h-11 items-center font-semibold text-cream hover:text-gold sm:min-h-0">
                        {monthLabel(r.month)}
                        {r.month === thisMonth ? <span className="ml-2 text-xs font-normal text-cream/50">so far</span> : null}
                      </Link>
                      <span className={r.profit < 0 ? "font-semibold tabular-nums text-danger" : "font-semibold tabular-nums text-gold"}>
                        {sign(r.profit)}
                        {formatIQD(Math.abs(r.profit))}
                      </span>
                    </div>

                    <div className="mt-3 space-y-1.5" aria-hidden="true">
                      <div className="h-2 rounded-full bg-ink">
                        <div className="h-2 rounded-full bg-ok/70" style={{ width: `${(r.in / max) * 100}%` }} />
                      </div>
                      <div className="h-2 rounded-full bg-ink">
                        <div className="h-2 rounded-full bg-danger/70" style={{ width: `${(r.out / max) * 100}%` }} />
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs tabular-nums">
                      <span className="text-ok">In +{formatIQD(r.in)}</span>
                      <span className="text-danger">Out −{formatIQD(r.out)}</span>
                      {change !== null ? (
                        <span className="text-cream/60">
                          {change === 0 ? "Same profit as" : `${sign(change)}${formatIQD(Math.abs(change))} profit vs`}{" "}
                          {monthLabel(prev!.month)}
                        </span>
                      ) : null}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

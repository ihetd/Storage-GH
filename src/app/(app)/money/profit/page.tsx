import Link from "next/link";
import { requireMoneyAccess } from "@/lib/rbac";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { formatIQD, todayBaghdad } from "@/lib/money";
import { monthlyProfit, type MonthProfit } from "@/lib/profit";

export const metadata = { title: "Profit · GymHood Storage" };

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

const signed = (n: number) => `${n < 0 ? "−" : ""}${formatIQD(Math.abs(n))}`;

function Line({ label, amount, minus, hint }: { label: string; amount: number; minus?: boolean; hint?: string | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="text-cream/70">
        {label}
        {hint ? <span className="ml-2 text-xs text-cream/50">{hint}</span> : null}
      </dt>
      <dd className="tabular-nums text-cream/80">{minus && amount !== 0 ? `−${formatIQD(amount)}` : formatIQD(amount)}</dd>
    </div>
  );
}

function Total({ label, amount, hint, strong }: { label: string; amount: number; hint?: string | null; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-edge/60 py-2">
      <dt className={strong ? "font-semibold text-cream" : "text-sm font-medium text-cream"}>
        {label}
        {hint ? <span className="ml-2 text-xs font-normal text-cream/50">{hint}</span> : null}
      </dt>
      <dd className={`tabular-nums font-semibold ${strong ? "text-lg" : ""} ${amount < 0 ? "text-danger" : strong ? "text-gold" : "text-cream"}`}>{signed(amount)}</dd>
    </div>
  );
}

function Month({ m, current }: { m: MonthProfit; current: boolean }) {
  const each = (n: number | null) => (n === null ? null : `${signed(n)} a piece`);
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="font-semibold text-cream">
          {monthLabel(m.month)}
          {current ? <span className="ml-2 text-xs font-normal text-cream/50">so far</span> : null}
        </h2>
        <span className="text-xs tabular-nums text-cream/60">
          {m.orders} {m.orders === 1 ? "order" : "orders"} · {m.pieces} {m.pieces === 1 ? "piece" : "pieces"}
        </span>
      </div>
      <dl className="mt-3">
        <Line label="Collected" amount={m.collected} />
        <Line label="Delivery" amount={m.delivery} minus />
        <Line label="Product cost" amount={m.cost} minus />
        <Total label="Raw profit" amount={m.raw} />
        <Line label="Advertising" amount={m.ads} minus hint={m.ads > 0 ? each(m.adsPerPiece) : null} />
        <Line label="Yousef replies" amount={m.replies} minus />
        <Total label="Net profit" amount={m.net} hint={each(m.netPerPiece)} strong />
      </dl>
      {m.uncosted > 0 ? (
        <p className="mt-2 text-xs text-warn">
          {m.uncosted} {m.uncosted === 1 ? "piece has" : "pieces have"} no cost saved, counted as 0.
        </p>
      ) : null}
    </Card>
  );
}

export default async function ProfitPage() {
  await requireMoneyAccess();
  const thisMonth = todayBaghdad().slice(0, 7);
  const months = (await monthlyProfit()).filter((m) => m.month <= thisMonth).slice(0, 12);

  return (
    <div className="space-y-6">
      <Link href="/money" className="inline-flex min-h-10 items-center text-sm text-cream/70 hover:text-cream">
        ← Money
      </Link>
      <PageHeader title="Profit" />
      {months.length === 0 ? (
        <EmptyState>No confirmed orders yet.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {months.map((m) => (
            <li key={m.month}>
              <Month m={m} current={m.month === thisMonth} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

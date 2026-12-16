import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Dashboard" };

const LOW_STOCK_AT = 3;

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});


// Who to credit for a stock change that no signed-in person made (userId is
// null): the source names itself instead of the row rendering a blank. The
// first three are history from the old online store.
const SOURCE_ACTORS: Record<string, string> = {
  SHOPIFY_ORDER: "Old store order",
  SHOPIFY_CANCEL: "Old store cancellation",
  SHOPIFY_REFUND: "Old store refund",
  RECONCILE: "Stock reconcile",
  STORE_ORDER: "Store order",
  STORE_RETURN: "Store order cancelled or returned",
};

function actorOf(a: {
  user: { name: string | null; username: string } | null;
  source: string;
}): string {
  if (a.user) return a.user.name || a.user.username;
  return SOURCE_ACTORS[a.source] ?? "System";
}

export default async function DashboardOverview() {
  await requireRole(["ADMIN"]);

  const [products, categories, templates, employees, recent, lowStock] =
    await Promise.all([
      prisma.product.count({ where: { scheduled: false, archived: false } }),
      prisma.category.count(),
      prisma.variantTemplate.count(),
      prisma.user.count(),
      prisma.stockAdjustment.findMany({
        take: 8,
        orderBy: { createdAt: "desc" },
        include: {
          user: { select: { name: true, username: true } },
          productVariant: {
            select: { label: true, product: { select: { name: true } } },
          },
        },
      }),
      prisma.productVariant.findMany({
        // A scheduled product is nought of everything by definition; listing it
        // as low stock would bury the sizes that genuinely need reordering.
        where: { quantity: { lte: LOW_STOCK_AT }, product: { scheduled: false, archived: false } },
        orderBy: [{ quantity: "asc" }, { label: "asc" }],
        take: 8,
        select: {
          id: true,
          label: true,
          quantity: true,
          product: { select: { id: true, name: true } },
        },
      }),
    ]);

  const cards = [
    { href: "/dashboard/products", label: "Products", value: products },
    { href: "/dashboard/categories", label: "Categories", value: categories },
    {
      href: "/dashboard/variant-templates",
      label: "Variant templates",
      value: templates,
    },
    { href: "/dashboard/employees", label: "Employees", value: employees },
  ];

  return (
    <div>
      <PageHeader
        title="Dashboard"
      />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="block">
            <Card className="transition hover:border-gold/40">
              <div className="text-4xl font-light text-gold tabular-nums">
                {c.value}
              </div>
              <div className="mt-1 text-sm text-cream/55">{c.label}</div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="eyebrow">
            Recent activity
          </h2>
          {recent.length === 0 ? (
            <p className="mt-3 text-sm text-cream/65">
              No stock changes yet. Adjustments made with the +/− buttons will
              show up here.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-edge/60">
              {recent.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <span className="text-cream/85">
                      {actorOf(a)}
                    </span>{" "}
                    <span
                      className={
                        a.delta > 0 ? "text-ok" : "text-danger"
                      }
                    >
                      {a.delta > 0 ? `+${a.delta}` : a.delta}
                    </span>{" "}
                    <span className="text-cream/60">
                      <bdi>{a.productVariant.product.name}</bdi> · <bdi>{a.productVariant.label}</bdi>
                    </span>{" "}
                    <span className="text-cream/60">
                      → {a.resultingQty}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs text-cream/60">
                    {timeFormat.format(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="eyebrow">
            Low stock
          </h2>
          {lowStock.length === 0 ? (
            <p className="mt-3 text-sm text-cream/65">
              Nothing running low — every variant is above {LOW_STOCK_AT}.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-edge/60">
              {lowStock.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <Link
                    href={`/dashboard/products/${v.product.id}/edit`}
                    className="inline-flex min-h-11 min-w-0 items-center truncate text-cream/85 hover:text-gold sm:min-h-0"
                  >
                    <bdi>{v.product.name}</bdi>{" "}
                    <span className="text-cream/65">· <bdi>{v.label}</bdi></span>
                  </Link>
                  <span
                    className={
                      v.quantity === 0
                        ? "shrink-0 rounded-full bg-danger-ink/60 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-danger ring-1 ring-inset ring-danger-edge"
                        : "shrink-0 rounded-full bg-warn-ink/50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-warn ring-1 ring-inset ring-warn-edge"
                    }
                  >
                    {v.quantity === 0 ? "Out" : `${v.quantity} left`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

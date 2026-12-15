import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { DELIVERY_FORMATS } from "@/lib/orders/export";
import { PROVINCES } from "@/lib/orders/intake";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { DraftCard } from "./draft-card";
import { ExportButton } from "./export-button";
import { OrderStatus } from "./order-status";
import { PasteForm } from "./paste-form";

export const metadata = { title: "Orders · GymHood Storage" };

const iqd = (n: number) => `${n.toLocaleString("en-US")} IQD`;
const when = (d: Date) =>
  d.toLocaleString("en-GB", { timeZone: "Asia/Baghdad", dateStyle: "medium", timeStyle: "short" });

const SOURCE_LABEL: Record<string, string> = { STORE: "Store", TELEGRAM: "Telegram", MANUAL: "Pasted" };

export default async function OrdersPage() {
  await requireRole(["ADMIN", "EDITOR"]);

  const [drafts, orders, products, waitingExport, lastExported] = await Promise.all([
    prisma.order.findMany({ where: { status: "DRAFT" }, orderBy: { createdAt: "asc" }, take: 50 }),
    prisma.order.findMany({
      where: { status: { not: "DRAFT" }, NOT: { status: "CANCELLED", stockTaken: false } },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { items: { orderBy: { title: "asc" } } },
    }),
    prisma.product.findMany({
      where: { scheduled: false },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        shopTitle: true,
        shopSubtitle: true,
        variants: { orderBy: { sortOrder: "asc" }, select: { id: true, label: true, quantity: true } },
      },
    }),
    prisma.order.count({ where: { status: "CONFIRMED", exportedAt: null } }),
    prisma.order.findFirst({ where: { exportedAt: { not: null } }, orderBy: { exportedAt: "desc" }, select: { exportedAt: true } }),
  ]);
  const lastAt = lastExported?.exportedAt ?? null;
  const lastFile = lastAt
    ? { at: lastAt.toISOString(), label: when(lastAt), count: await prisma.order.count({ where: { exportedAt: lastAt } }) }
    : null;

  const catalog = products.map((p) => ({
    id: p.id,
    name: p.shopTitle ? `${p.name} · ${p.shopTitle}${p.shopSubtitle ? ` ${p.shopSubtitle}` : ""}` : p.name,
    variants: p.variants,
  }));

  return (
    <div>
      <PageHeader
        title="Orders"
        description="Messages wait here until someone checks them. Confirming takes the pieces from stock; cancelling puts them back."
        actions={<ExportButton waiting={waitingExport} last={lastFile} companies={DELIVERY_FORMATS.map((f) => ({ id: f.id, name: f.name }))} />}
      />

      <section aria-labelledby="review-h" className="mb-10">
        <h2 id="review-h" className="eyebrow mb-3">
          Waiting for review · {drafts.length}
        </h2>
        {drafts.length === 0 ? (
          <EmptyState>Nothing is waiting. New Telegram messages appear here by themselves.</EmptyState>
        ) : (
          <div className="space-y-4">
            {drafts.map((d) => (
              <DraftCard
                key={d.id}
                catalog={catalog}
                provinces={PROVINCES}
                draft={{
                  id: d.id,
                  number: d.number,
                  source: d.source,
                  rawMessage: d.rawMessage,
                  productText: d.productText,
                  issues: d.issues,
                  phone: d.phone,
                  phone2: d.phone2,
                  governorate: d.governorate,
                  area: d.area,
                  address: d.address,
                  note: d.note,
                  type: d.type,
                  total: d.total,
                  createdAt: when(d.createdAt),
                }}
              />
            ))}
          </div>
        )}
        <Card className="mt-4">
          <PasteForm />
        </Card>
      </section>

      <section aria-labelledby="orders-h">
        <h2 id="orders-h" className="eyebrow mb-3">
          Orders
        </h2>
        {orders.length === 0 ? (
          <EmptyState>No orders yet.</EmptyState>
        ) : (
          <div className="space-y-4">
            {orders.map((o) => (
              <Card key={o.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold text-gold">
                      #{o.number}
                      {o.customerName && o.customerName !== "A" ? (
                        <>
                          {" · "}
                          <span dir="auto">{o.customerName}</span>
                        </>
                      ) : null}
                      <span className="text-sm font-medium text-olive"> · {SOURCE_LABEL[o.source] ?? o.source}</span>
                      {o.type !== "DEFAULT" ? <span className="text-sm font-medium text-warn-soft"> · {o.type}</span> : null}
                    </h3>
                    <p className="mt-1 text-sm text-cream/85">
                      <a className="underline underline-offset-4" href={`tel:${o.phone}`}>
                        {o.phone}
                      </a>
                      {" · "}
                      <a
                        className="underline underline-offset-4"
                        href={`https://wa.me/964${o.phone.slice(1)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        WhatsApp
                      </a>
                    </p>
                    <p className="mt-1 text-sm text-cream/85" dir="auto">
                      {[...new Set([o.governorate, o.area, o.address].filter(Boolean))].join("، ")}
                    </p>
                    {o.note ? (
                      <p className="mt-1 text-sm text-warn-soft" dir="auto">
                        {o.note}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-olive">
                      {when(o.createdAt)}
                      {o.exportedAt ? ` · sent to delivery ${when(o.exportedAt)}` : ""}
                    </p>
                  </div>
                  <OrderStatus id={o.id} status={o.status} locked={o.stockReturned} />
                </div>
                <ul className="mt-4 space-y-1 border-t border-edge pt-3 text-sm">
                  {o.items.map((i) => (
                    <li key={i.id} dir="auto">
                      {i.title}
                      {i.subtitle ? ` · ${i.subtitle}` : ""} · {i.size} × {i.qty}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex justify-between border-t border-edge pt-3 text-sm font-bold text-cream">
                  <span>Collect on delivery</span>
                  <span className="tabular-nums">{iqd(o.total)}</span>
                </p>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

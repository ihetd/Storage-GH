import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { OrderStatus } from "./order-status";

export const metadata = { title: "Orders · Dashboard" };

const iqd = (n: number) => `${n.toLocaleString("en-US")} IQD`;

export default async function OrdersPage() {
  await requireRole(["ADMIN"]);

  const orders = await prisma.order.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { items: { orderBy: { title: "asc" } } },
  });
  const fresh = orders.filter((o) => o.status === "NEW").length;

  return (
    <div>
      <PageHeader
        title="Orders"
        description={`Orders from gymhood.cc, newest first. ${fresh} new. Stock is taken when the order is placed.`}
      />
      {orders.length === 0 ? (
        <EmptyState>No orders yet. They appear here the moment a customer orders.</EmptyState>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <Card key={o.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gold">
                    #{o.number} · <span dir="auto">{o.customerName}</span>
                  </h2>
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
                    {o.governorate}، {o.address}
                  </p>
                  {o.note ? (
                    <p className="mt-1 text-sm text-warn-soft" dir="auto">
                      {o.note}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-olive">
                    {o.createdAt.toLocaleString("en-GB", { timeZone: "Asia/Baghdad", dateStyle: "medium", timeStyle: "short" })}
                  </p>
                </div>
                <OrderStatus id={o.id} status={o.status} locked={o.stockReturned} />
              </div>
              <ul className="mt-4 space-y-1 border-t border-edge pt-3 text-sm">
                {o.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-3">
                    <span dir="auto">
                      {i.title}
                      {i.subtitle ? ` · ${i.subtitle}` : ""} · {i.size} × {i.qty}
                    </span>
                    <span className="shrink-0 tabular-nums">{iqd(i.price * i.qty)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex justify-between border-t border-edge pt-3 text-sm font-bold text-cream">
                <span>Collect on delivery (incl. {iqd(o.deliveryFee)} delivery)</span>
                <span className="tabular-nums">{iqd(o.total)}</span>
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

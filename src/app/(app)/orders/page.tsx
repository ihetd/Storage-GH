import Link from "next/link";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { dayRange, dayShort, dayTitle, parseDay, shiftDay, shopDay } from "@/lib/orders/days";
import { DELIVERY_FORMATS } from "@/lib/orders/export";
import { PROVINCES } from "@/lib/orders/intake";
import { PART_RETURN, PART_RETURN_PRICE, TELEGRAM_EDIT, TELEGRAM_EDIT_CHECKED, type OrderChangeLine } from "@/lib/orders/service";
import { Card, EmptyState, PageHeader, btnSecondary, inputClass } from "@/components/ui";
import { CatalogProvider } from "./catalog";
import { DraftCard } from "./draft-card";
import type { AiPick } from "@/lib/orders/ai-picks";
import { SendAgain } from "./send-again";
import { TelegramEdited } from "./telegram-edit";
import { AiConfirmed } from "./ai-confirmed";
import { PartReturn } from "./part-return";
import { ExportButton } from "./export-button";
import { OrderEdit } from "./order-edit";
import { OrderStatus } from "./order-status";
import { PasteForm } from "./paste-form";

export const metadata = { title: "Orders · GymHood Storage" };

const iqd = (n: number) => `${n.toLocaleString("en-US")} IQD`;
const when = (d: Date) =>
  d.toLocaleString("en-GB", { timeZone: "Asia/Baghdad", dateStyle: "medium", timeStyle: "short" });
const clock = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: "Asia/Baghdad", hour: "2-digit", minute: "2-digit" });

const SOURCE_LABEL: Record<string, string> = { STORE: "Store", TELEGRAM: "Telegram", MANUAL: "Pasted" };

// The three groups the page counts and filters by. An order from the store is
// NEW until staff confirm it, so it waits beside the Telegram drafts.
const WAITING = ["DRAFT", "NEW"];
const CONFIRMED = ["CONFIRMED", "SHIPPED", "DELIVERED"];
const groupOf = (status: string) => (WAITING.includes(status) ? "waiting" : CONFIRMED.includes(status) ? "confirmed" : "closed");

// A message someone marked "not an order" never held stock; it is not an order
// and is left out of every list and every count.
const REAL_ORDER: Prisma.OrderWhereInput = { NOT: { status: "CANCELLED", stockTaken: false } };

const SHOWS = ["all", "waiting", "confirmed"] as const;
type Show = (typeof SHOWS)[number];

/** The digits of a typed phone, as phones are stored (07XXXXXXXXX). */
function phoneDigits(typed: string | undefined): string {
  const digits = (typed ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
  return digits.replace(/^(00964|964)/, "0").slice(0, 15);
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ day?: string; show?: string; phone?: string }> }) {
  await requireRole(["ADMIN", "EDITOR"]);
  const params = await searchParams;
  const today = shopDay();
  const asked = parseDay(params.day);
  // No day in the future: nothing can be there yet.
  const day = asked && asked <= today ? asked : today;
  const show: Show = (SHOWS as readonly string[]).includes(params.show ?? "") ? (params.show as Show) : "all";
  const { from, to } = dayRange(day);
  // Finding an order by its phone looks through every day, not only this one.
  // The digits may be any part of the number, typed with Arabic or Latin digits.
  const phone = phoneDigits(params.phone);
  const searching = phone.length >= 4;

  const [dayOrders, byStatus, waitingDays, products, waitingExport, lastExported] = await Promise.all([
    prisma.order.findMany({
      where: searching ? { OR: [{ phone: { contains: phone } }, { phone2: { contains: phone } }], ...REAL_ORDER } : { createdAt: { gte: from, lt: to }, ...REAL_ORDER },
      orderBy: { createdAt: "asc" },
      take: searching ? 60 : 400,
      include: {
        items: { orderBy: { title: "asc" }, include: { productVariant: { select: { productId: true } } } },
        changes: { orderBy: { createdAt: "desc" } },
      },
    }),
    prisma.order.groupBy({ by: ["status"], where: REAL_ORDER, _count: { _all: true } }),
    // Days that still have something waiting, counted on the shop's calendar.
    prisma.$queryRaw<{ day: string; n: bigint }[]>`
      SELECT to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Baghdad', 'YYYY-MM-DD') AS day, count(*) AS n
      FROM "Order" WHERE status IN ('DRAFT', 'NEW')
      GROUP BY 1 ORDER BY 1 DESC LIMIT 60`,
    prisma.product.findMany({
      where: { scheduled: false, archived: false },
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

  const waiting = dayOrders.filter((o) => groupOf(o.status) === "waiting");

  // The same customer posted twice is the usual way an order gets shipped
  // twice. Look three days back for other live orders with the same phone.
  const draftPhones = [...new Set(waiting.filter((o) => o.status === "DRAFT" && o.phone).map((o) => o.phone))];
  const samePhone = draftPhones.length
    ? await prisma.order.findMany({
        where: {
          phone: { in: draftPhones },
          createdAt: { gte: new Date(from.getTime() - 3 * 86_400_000), lt: to },
          status: { notIn: ["CANCELLED", "RETURNED"] },
        },
        orderBy: { number: "asc" },
        select: { id: true, number: true, phone: true, total: true, status: true },
        take: 500,
      })
    : [];
  const confirmed = dayOrders.filter((o) => groupOf(o.status) === "confirmed").reverse(); // newest first
  const closed = dayOrders.filter((o) => groupOf(o.status) === "closed").reverse();

  const all = { total: 0, waiting: 0, confirmed: 0, closed: 0 };
  for (const g of byStatus) {
    all.total += g._count._all;
    all[groupOf(g.status)] += g._count._all;
  }
  const otherDays = waitingDays.filter((d) => d.day !== day).map((d) => ({ day: d.day, n: Number(d.n) }));
  const waitingElsewhere = otherDays.reduce((a, d) => a + d.n, 0);

  const href = (d: string, s: Show = show) => {
    const q = new URLSearchParams();
    if (d !== today) q.set("day", d);
    if (s !== "all") q.set("show", s);
    const text = q.toString();
    return text ? `/orders?${text}` : "/orders";
  };
  const tabs: { id: Show; label: string; n: number }[] = [
    { id: "all", label: "All", n: dayOrders.length },
    { id: "waiting", label: "Not confirmed", n: waiting.length },
    { id: "confirmed", label: "Confirmed", n: confirmed.length },
  ];
  const navLink = "inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2 py-2 text-sm text-cream/80 hover:bg-raised sm:min-h-0 sm:px-3";

  return (
    <CatalogProvider catalog={catalog} provinces={PROVINCES}>
      <PageHeader
        title="Orders"
        actions={<ExportButton waiting={waitingExport} last={lastFile} companies={DELIVERY_FORMATS.map((f) => ({ id: f.id, name: f.name }))} />}
      />

      {/* --- which day --- */}
      <Card className="mb-4">
        <nav aria-label="Day" className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
          <Link href={href(shiftDay(day, -1))} className={navLink} aria-label={`Previous day, ${dayShort(shiftDay(day, -1))}`}>
            ← {dayShort(shiftDay(day, -1))}
          </Link>
          <h2 className="text-center text-base font-bold text-cream">
            {dayTitle(day)}
            {day === today ? <span className="font-medium text-gold"> · Today</span> : null}
          </h2>
          {day < today ? (
            <Link href={href(shiftDay(day, 1))} className={navLink} aria-label={`Next day, ${dayShort(shiftDay(day, 1))}`}>
              {dayShort(shiftDay(day, 1))} →
            </Link>
          ) : (
            <span className={`${navLink} invisible`} aria-hidden="true">
              {dayShort(day)} →
            </span>
          )}
        </nav>
        <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-3 border-t border-edge pt-3">
          <form action="/orders" role="search" className="flex min-w-0 items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="phone-find" className="mb-1 block text-xs font-medium text-cream/60">
                Find by phone
              </label>
              <input id="phone-find" type="search" name="phone" inputMode="tel" autoComplete="off" placeholder="07…" defaultValue={searching ? phone : ""} minLength={4} required className={`${inputClass} sm:w-56`} />
            </div>
            <button type="submit" className={btnSecondary}>
              Find
            </button>
          </form>
          <form action="/orders" className="flex items-end gap-2">
            <div>
              <label htmlFor="day-pick" className="mb-1 block text-xs font-medium text-cream/60">
                Go to a day
              </label>
              <input id="day-pick" type="date" name="day" defaultValue={day} max={today} required className={`${inputClass} w-auto`} />
            </div>
            {show !== "all" ? <input type="hidden" name="show" value={show} /> : null}
            <button type="submit" className={btnSecondary}>
              Go
            </button>
          </form>
          {day !== today ? (
            <Link href={href(today)} className={`${btnSecondary} sm:ml-auto`}>
              Back to today
            </Link>
          ) : null}
        </div>
      </Card>

      {searching ? (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/50 bg-raised px-4 py-3 text-sm text-cream">
          <p>
            {dayOrders.length === 0 ? "No order has" : dayOrders.length === 1 ? "1 order has" : `${dayOrders.length} orders have`} a phone containing{" "}
            <strong className="tabular-nums text-gold">{phone}</strong>, from all days.
            {dayOrders.length === 60 ? " Showing the first 60; type more digits." : ""}
          </p>
          <Link href={href(day)} className={btnSecondary}>
            Back to the day
          </Link>
        </div>
      ) : null}

      {/* --- the numbers --- */}
      <dl className="mb-2 grid grid-cols-3 gap-3">
        {[
          { label: searching ? "Orders found" : "Orders this day", n: dayOrders.length, tone: "text-cream" },
          { label: "Confirmed", n: confirmed.length, tone: "text-ok" },
          { label: "Not confirmed", n: waiting.length, tone: waiting.length ? "text-warn-soft" : "text-cream" },
        ].map((t) => (
          <div key={t.label} className="rounded-2xl border border-edge bg-surface px-4 py-3">
            <dt className="text-xs font-medium text-cream/60">{t.label}</dt>
            <dd className={`mt-1 text-3xl font-light leading-none tabular-nums ${t.tone}`}>{t.n}</dd>
          </div>
        ))}
      </dl>
      <p className="mb-4 text-sm text-olive">
        {closed.length ? `${closed.length} cancelled or returned this day. ` : ""}
        All days together: <span className="tabular-nums text-cream">{all.total}</span> orders ·{" "}
        <span className="tabular-nums text-cream">{all.confirmed}</span> confirmed ·{" "}
        <span className="tabular-nums text-cream">{all.waiting}</span> not confirmed
        {all.closed ? (
          <>
            {" · "}
            <span className="tabular-nums text-cream">{all.closed}</span> cancelled or returned
          </>
        ) : null}
      </p>

      {waitingElsewhere > 0 ? (
        <div role="status" className="mb-4 rounded-xl border border-warn-edge bg-warn-ink/60 px-4 py-3 text-sm text-warn-soft">
          <p className="font-medium">
            {waitingElsewhere} {waitingElsewhere === 1 ? "order from another day is" : "orders from other days are"} still not confirmed:
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {otherDays.slice(0, 14).map((d) => (
              <li key={d.day}>
                <Link href={href(d.day, "waiting")} className="inline-flex min-h-11 items-center rounded-full border border-warn-edge px-3 py-1 underline-offset-4 hover:underline sm:min-h-0">
                  {dayShort(d.day)} · {d.n}
                </Link>
              </li>
            ))}
            {otherDays.length > 14 ? <li className="self-center">and {otherDays.length - 14} more days</li> : null}
          </ul>
        </div>
      ) : null}

      {/* --- filter --- */}
      <nav aria-label="Show" className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-edge [scrollbar-width:none]">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={href(day, t.id)}
            aria-current={show === t.id ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center border-b-2 px-4 py-2 text-sm font-medium ${
              show === t.id ? "border-gold text-gold" : "border-transparent text-cream/70 hover:text-cream"
            }`}
          >
            {t.label} <span className="ml-1.5 tabular-nums text-cream/60">{t.n}</span>
          </Link>
        ))}
      </nav>

      {dayOrders.length >= 400 ? (
        <p className="mb-4 text-sm text-warn-soft">This day has more than 400 orders; only the first 400 are shown.</p>
      ) : null}

      {show !== "confirmed" ? (
        <section aria-labelledby="waiting-h" className="mb-10">
          <h2 id="waiting-h" className="eyebrow mb-3">
            Not confirmed · {waiting.length}
          </h2>
          {waiting.length === 0 ? (
            <EmptyState>
              {day === today ? "Nothing is waiting. New Telegram messages appear here by themselves." : "Nothing from this day is waiting."}
            </EmptyState>
          ) : (
            <div className="space-y-4">
              {waiting.map((o) =>
                o.status === "DRAFT" ? (
                  <DraftCard
                    key={o.id}
                    draft={{
                      id: o.id,
                      number: o.number,
                      source: o.source,
                      sender: o.sender,
                      rawMessage: o.rawMessage,
                      productText: o.productText,
                      aiPicks: Array.isArray(o.aiPicks) ? (o.aiPicks as AiPick[]) : null,
                      issues: o.issues,
                      phone: o.phone,
                      phone2: o.phone2,
                      governorate: o.governorate,
                      area: o.area,
                      address: o.address,
                      note: o.note,
                      type: o.type,
                      total: o.total,
                      createdAt: when(o.createdAt),
                      twins: samePhone
                        .filter((t) => t.phone === o.phone && t.id !== o.id)
                        .map((t) => ({ number: t.number, samePrice: t.total === o.total, confirmed: t.status !== "DRAFT" })),
                    }}
                  />
                ) : (
                  <OrderCard key={o.id} o={o} dated={searching} />
                ),
              )}
            </div>
          )}
          {day === today ? (
            <Card className="mt-4">
              <PasteForm />
            </Card>
          ) : null}
        </section>
      ) : null}

      {show !== "waiting" ? (
        <section aria-labelledby="confirmed-h" className="mb-10">
          <h2 id="confirmed-h" className="eyebrow mb-3">
            Confirmed · {confirmed.length}
          </h2>
          {confirmed.length === 0 ? (
            <EmptyState>No confirmed orders on this day.</EmptyState>
          ) : (
            <div className="space-y-4">
              {confirmed.map((o) => (
                <OrderCard key={o.id} o={o} dated={searching} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {show === "all" && closed.length > 0 ? (
        <section aria-labelledby="closed-h">
          <h2 id="closed-h" className="eyebrow mb-3">
            Cancelled or returned · {closed.length}
          </h2>
          <div className="space-y-4">
            {closed.map((o) => (
              <OrderCard key={o.id} o={o} dated={searching} />
            ))}
          </div>
        </section>
      ) : null}
    </CatalogProvider>
  );
}

type FullOrder = Prisma.OrderGetPayload<{
  include: { items: { include: { productVariant: { select: { productId: true } } } }; changes: true };
}>;

function OrderCard({ o, dated = false }: { o: FullOrder; dated?: boolean }) {
  const open = !o.stockReturned && groupOf(o.status) !== "closed";
  const linesOf = (ch: (typeof o.changes)[number]) => ch.changes as OrderChangeLine[];
  // Notes about the Telegram message are not changes to the order itself.
  const isNote = (ch: (typeof o.changes)[number]) => linesOf(ch).every((l) => l.field === TELEGRAM_EDIT || l.field === TELEGRAM_EDIT_CHECKED || l.field === PART_RETURN || l.field === PART_RETURN_PRICE);
  const lastChange = o.changes.find((ch) => !isNote(ch))?.createdAt ?? null;
  const telegramEdit = o.changes[0] ? linesOf(o.changes[0]).find((l) => l.field === TELEGRAM_EDIT) : undefined;
  const changedAfterExport = o.exportedAt !== null && lastChange !== null && lastChange > o.exportedAt;

  return (
    <Card>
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
            <span className="text-sm font-medium text-olive">
              {" "}
              · {SOURCE_LABEL[o.source] ?? o.source}
              {o.sender ? <> · <bdi dir="auto">{o.sender}</bdi></> : null}
            </span>
            {o.type !== "DEFAULT" ? <span className="text-sm font-medium text-warn-soft"> · {o.type}</span> : null}
          </h3>
          <p className="mt-1 text-sm text-cream/85">
            <a className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-0" href={`tel:${o.phone}`}>
              {o.phone}
            </a>
            {" · "}
            <a className="inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-0" href={`https://wa.me/964${o.phone.slice(1)}`} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
            {o.phone2 ? <> · {o.phone2}</> : null}
          </p>
          <p className="mt-1 text-left text-sm text-cream/85" dir="auto">
            {[...new Set([o.governorate, o.area, o.address].filter(Boolean))].join("، ")}
          </p>
          {o.note ? (
            <p className="mt-1 text-left text-sm text-warn-soft" dir="auto">
              {o.note}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-olive">
            {dated ? when(o.createdAt) : clock(o.createdAt)}
            {o.exportedAt ? ` · sent to delivery ${when(o.exportedAt)}` : ""}
          </p>
          {changedAfterExport ? (
            <p className="mt-2 rounded-lg border border-warn-edge bg-warn-ink/60 px-3 py-2 text-sm text-warn-soft">
              Changed after it was sent to delivery. The delivery company has the old details.
            </p>
          ) : null}
          {o.aiConfirmed && open ? <AiConfirmed id={o.id} /> : null}
          {telegramEdit && open ? <TelegramEdited id={o.id} before={telegramEdit.from} now={telegramEdit.to} /> : null}
          {changedAfterExport && o.status === "CONFIRMED" ? (
            <SendAgain id={o.id} number={o.number} />
          ) : null}
        </div>
        <OrderStatus id={o.id} status={o.status} locked={o.stockReturned} />
      </div>
      <ul className="mt-4 space-y-1 border-t border-edge pt-3 text-sm">
        {o.items.map((i) => (
          <li key={i.id}>
            <bdi>{i.title}</bdi>
            {i.subtitle ? <> · <bdi>{i.subtitle}</bdi></> : null} · <bdi>{i.size}</bdi> × {i.qty}
          </li>
        ))}
      </ul>
      <p className="mt-3 flex justify-between border-t border-edge pt-3 text-sm font-bold text-cream">
        <span>Collect on delivery</span>
        <span className="tabular-nums">{iqd(o.total)}</span>
      </p>
      {o.deliveryFee > 0 ? (
        <p className="mt-1 flex justify-between text-xs text-olive">
          <span>Products {iqd(o.subtotal)} + delivery {iqd(o.deliveryFee)}</span>
        </p>
      ) : null}
      {open && CONFIRMED.includes(o.status) && o.items.reduce((a, i) => a + i.qty, 0) > 1 ? (
        <PartReturn id={o.id} total={o.total} items={o.items.map((i) => ({ id: i.id, name: `${i.title}${i.subtitle ? ` · ${i.subtitle}` : ""} · ${i.size}`, qty: i.qty }))} />
      ) : null}

      {o.changes.length > 0 ? (
        <details className="mt-3 border-t border-edge pt-3 text-sm">
          <summary className="cursor-pointer text-cream/80">
            Changes made after confirming · {o.changes.length}
          </summary>
          <ol className="mt-2 space-y-3">
            {o.changes.map((c) => (
              <li key={c.id}>
                <p className="text-xs text-olive">
                  {when(c.createdAt)} · {c.userName}
                </p>
                <ul className="mt-1 space-y-1">
                  {(c.changes as OrderChangeLine[]).map((line, n) => (
                    <li key={n} className="text-cream/85">
                      <span className="text-cream/60">{line.field}: </span>
                      <bdi dir="auto" className="line-through decoration-cream/40">
                        {line.from || "empty"}
                      </bdi>
                      {" → "}
                      <bdi dir="auto" className="text-cream">
                        {line.to || "empty"}
                      </bdi>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </details>
      ) : null}

      {open ? (
        <OrderEdit
          // A saved change gives the form fresh starting values.
          key={`${o.id}:${o.updatedAt.getTime()}`}
          order={{
            id: o.id,
            number: o.number,
            customerName: o.customerName,
            phone: o.phone,
            phone2: o.phone2,
            governorate: o.governorate,
            area: o.area,
            address: o.address,
            note: o.note,
            type: o.type,
            total: o.total,
            exported: o.exportedAt ? when(o.exportedAt) : null,
            items: o.items.map((i) => ({ productId: i.productVariant?.productId ?? null, variantId: i.productVariantId, qty: i.qty })),
          }}
        />
      ) : null}
    </Card>
  );
}

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiRole } from "@/lib/rbac";
import { buildDeliveryFile, deliveryFormat, type DeliveryFormat, type ExportResult } from "@/lib/orders/export";
import { claimForExport } from "@/lib/orders/sales";
import { BusyError } from "@/lib/orders/stock";

// POST /api/orders/export  (optional ?format=<id> when more than one company is offered)
// Downloads confirmed orders that have not gone out yet, and marks the ones
// that made it into the file. POST, not GET, because it changes data: a link
// preview or a prefetch must never mark orders as sent.
//
// POST /api/orders/export?again=<time> downloads an earlier file once more,
// unchanged, for when the download was lost. It marks nothing.
export async function POST(req: Request) {
  const gate = await requireApiRole(["ADMIN", "EDITOR"]);
  if (gate instanceof NextResponse) return gate;

  const params = new URL(req.url).searchParams;
  const format = deliveryFormat(params.get("format"));
  const again = params.get("again");
  if (again !== null) {
    const at = new Date(again);
    if (Number.isNaN(at.getTime())) return NextResponse.json({ error: "Unknown file." }, { status: 400 });
    const earlier = await prisma.order.findMany({ where: { exportedAt: at }, orderBy: { number: "asc" }, select: EXPORT_FIELDS });
    const file = buildDeliveryFile(earlier, format);
    if (file.includedIds.length === 0) return NextResponse.json({ error: "That file has no orders." }, { status: 404 });
    return fileResponse(file, format, at);
  }

  const orders = await prisma.order.findMany({
    where: { status: "CONFIRMED", exportedAt: null },
    orderBy: { number: "asc" },
    select: EXPORT_FIELDS,
  });

  const file = buildDeliveryFile(orders, format);
  if (file.includedIds.length === 0) {
    return NextResponse.json(
      { error: orders.length ? "Every waiting order has a problem. Fix them first." : "No confirmed orders are waiting." },
      { status: 409 },
    );
  }

  // Claim first, then write only what was claimed. If two people export at the
  // same moment, each order lands in exactly one of the two files. The same
  // step enters the claimed orders in Money.
  let now: Date;
  let mine: Set<string>;
  try {
    const done = await claimForExport(file.includedIds, gate.user.id);
    now = done.at;
    mine = new Set(done.ids);
  } catch (e) {
    if (e instanceof BusyError) return NextResponse.json({ error: "Someone else is changing these orders. Try again in a moment." }, { status: 409 });
    throw e;
  }
  const claimed = buildDeliveryFile(orders.filter((o) => mine.has(o.id)), format);
  if (claimed.includedIds.length === 0) {
    return NextResponse.json({ error: "Someone else just exported these orders." }, { status: 409 });
  }

  return fileResponse({ ...claimed, skipped: file.skipped }, format, now);
}

const EXPORT_FIELDS = {
  id: true, number: true, type: true, customerName: true, phone: true, phone2: true, governorate: true,
  area: true, address: true, note: true, total: true,
  items: { select: { title: true, subtitle: true, size: true, qty: true, price: true } },
} as const;

function fileResponse(file: ExportResult, format: DeliveryFormat, at: Date) {
  return new NextResponse(new Blob([file.body as BlobPart]), {
    headers: {
      "content-type": format.contentType,
      "content-disposition": `attachment; filename="${format.fileName(at.toISOString().slice(0, 10))}"`,
      "x-orders-included": String(file.includedIds.length),
      "x-orders-skipped": String(file.skipped.length),
      // Which ones, so the person knows what to fix (numbers only: headers are ASCII).
      "x-orders-skipped-numbers": file.skipped.slice(0, 40).map((x) => x.number).join(","),
      "cache-control": "no-store",
    },
  });
}

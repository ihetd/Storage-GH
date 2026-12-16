"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireRole } from "@/lib/rbac";
import { draftFromMessage } from "@/lib/orders/intake";
import { PROBLEM_TEXT, parsePrice } from "@/lib/orders/rules";
import {
  STAFF_STATUSES,
  changeStatus,
  confirmDraft,
  createDraft,
  editOrder,
  markTelegramEditChecked,
  telegramRefOfOrder,
  sendToDeliveryAgain,
  type ConfirmInput,
  type StaffStatus,
  returnPart,
} from "@/lib/orders/service";
import { REACTION, setReaction } from "@/lib/orders/telegram";
import type { ActionResult, FormState } from "./types";

// Staff actions on orders. Each one checks who is asking, calls the service,
// then refreshes the pages and the Telegram emoji. No order logic lives here.

const STAFF = ["ADMIN", "EDITOR"] as const;

function refresh() {
  revalidatePath("/orders");
  revalidatePath("/");
  revalidatePath("/dashboard");
}

/** The order fields as the review and edit forms send them. Null: the items could not be read. */
function readOrderForm(formData: FormData): ConfirmInput | null {
  let items: { variantId: string; qty: number }[] = [];
  try {
    const raw: unknown = JSON.parse(String(formData.get("items") ?? "[]"));
    if (Array.isArray(raw)) {
      items = raw.flatMap((r) =>
        r && typeof r.variantId === "string" && Number.isInteger(r.qty) ? [{ variantId: r.variantId, qty: r.qty }] : [],
      );
    }
  } catch {
    return null;
  }
  return {
    phone: String(formData.get("phone") ?? ""),
    phone2: String(formData.get("phone2") ?? "") || null,
    governorate: String(formData.get("governorate") ?? ""),
    area: String(formData.get("area") ?? "") || null,
    address: String(formData.get("address") ?? ""),
    note: String(formData.get("note") ?? "") || null,
    type: String(formData.get("type") ?? "DEFAULT"),
    price: parsePrice(String(formData.get("price") ?? "")),
    items,
  };
}

/** Paste a message by hand: it becomes a draft, exactly like one from Telegram. */
export async function addPastedOrder(formData: FormData): Promise<FormState> {
  await requireRole([...STAFF]);
  const raw = String(formData.get("message") ?? "").trim();
  if (raw.length < 5) return { error: "Paste the order message first." };
  const draft = draftFromMessage(raw, "MANUAL");
  await createDraft(draft);
  refresh();
  return { ok: true };
}

export async function confirmOrder(formData: FormData): Promise<FormState> {
  const user = await requireRole([...STAFF]);
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Missing order." };

  const input = readOrderForm(formData);
  if (!input) return { error: "Could not read the picked products." };

  const res = await confirmDraft(id, input, user.id);
  // Say exactly what is wrong, not only that something is.
  if (!res.ok) return { error: res.problems?.length ? res.problems.map((c) => PROBLEM_TEXT[c]).join(" ") : res.error };

  refresh();
  // The emoji goes on after the response: Telegram being slow must not keep
  // the person waiting, and a failed emoji must not undo a confirmed order.
  after(() => setReaction(res.telegram, REACTION.confirmed));
  return { ok: true };
}

/** Change a confirmed order without cancelling it. The service re-checks everything. */
export async function saveOrderEdit(formData: FormData): Promise<FormState> {
  const user = await requireRole([...STAFF]);
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Missing order." };
  const input = readOrderForm(formData);
  if (!input) return { error: "Could not read the picked products." };

  const res = await editOrder(id, { ...input, customerName: String(formData.get("customerName") ?? "") }, { id: user.id, name: user.name || user.username });
  if (!res.ok) return { error: res.problems?.length ? res.problems.map((c) => PROBLEM_TEXT[c]).join(" ") : res.error };
  refresh();
  // A message flagged for an edit goes back to "confirmed" once a person has dealt with it.
  if (res.changes.length > 0) after(async () => setReaction(await telegramRefOfOrder(id), REACTION.confirmed));
  return { ok: true };
}

export async function setOrderStatus(orderId: string, status: string): Promise<ActionResult> {
  await requireRole([...STAFF]);
  if (!(STAFF_STATUSES as readonly string[]).includes(status)) return { error: "Unknown status." };
  const res = await changeStatus(orderId, status as StaffStatus);
  if (!res.ok) return { error: res.error };
  refresh();
  if (status === "CANCELLED") after(() => setReaction(res.telegram, REACTION.cancelled));
  return {};
}

export async function sendOrderAgain(orderId: string): Promise<ActionResult> {
  const user = await requireRole([...STAFF]);
  const res = await sendToDeliveryAgain(orderId, { id: user.id, name: user.name || user.username });
  if (!res.ok) return { error: res.error };
  refresh();
  return {};
}

/** Some pieces of a confirmed order came back: put them on the shelf, keep the rest on the order. */
export async function returnPartOfOrder(formData: FormData): Promise<FormState> {
  const user = await requireRole([...STAFF]);
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Missing order." };
  const lines: { itemId: string; qty: number }[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("back:")) continue;
    const qty = Number(value);
    if (Number.isInteger(qty) && qty > 0) lines.push({ itemId: key.slice(5), qty });
  }
  const typed = String(formData.get("newTotal") ?? "").trim();
  const newTotal = typed ? parsePrice(typed) : null;
  if (typed && newTotal === null) return { error: "The amount is not a valid price." };
  const res = await returnPart(id, lines, newTotal, { id: user.id, name: user.name || user.username });
  if (!res.ok) return { error: res.error };
  refresh();
  return { ok: true };
}

/** A person looked at an order the AI confirmed and found it right. */
export async function ackAiConfirm(orderId: string): Promise<ActionResult> {
  await requireRole([...STAFF]);
  await prisma.order.updateMany({ where: { id: orderId }, data: { aiConfirmed: false } });
  refresh();
  return {};
}

export async function ackTelegramEdit(orderId: string): Promise<ActionResult> {
  const user = await requireRole([...STAFF]);
  const res = await markTelegramEditChecked(orderId, { id: user.id, name: user.name || user.username });
  if (!res.ok) return { error: res.error };
  refresh();
  after(() => setReaction(res.telegram, REACTION.confirmed));
  return {};
}

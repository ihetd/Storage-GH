"use server";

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
  type StaffStatus,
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

  let items: { variantId: string; qty: number }[] = [];
  try {
    const raw: unknown = JSON.parse(String(formData.get("items") ?? "[]"));
    if (Array.isArray(raw)) {
      items = raw.flatMap((r) =>
        r && typeof r.variantId === "string" && Number.isInteger(r.qty) ? [{ variantId: r.variantId, qty: r.qty }] : [],
      );
    }
  } catch {
    return { error: "Could not read the picked products." };
  }

  const res = await confirmDraft(
    id,
    {
      phone: String(formData.get("phone") ?? ""),
      phone2: String(formData.get("phone2") ?? "") || null,
      governorate: String(formData.get("governorate") ?? ""),
      area: String(formData.get("area") ?? "") || null,
      address: String(formData.get("address") ?? ""),
      note: String(formData.get("note") ?? "") || null,
      type: String(formData.get("type") ?? "DEFAULT"),
      price: parsePrice(String(formData.get("price") ?? "")),
      items,
    },
    user.id,
  );
  // Say exactly what is wrong, not only that something is.
  if (!res.ok) return { error: res.problems?.length ? res.problems.map((c) => PROBLEM_TEXT[c]).join(" ") : res.error };

  refresh();
  // The emoji goes on after the response: Telegram being slow must not keep
  // the person waiting, and a failed emoji must not undo a confirmed order.
  after(() => setReaction(res.telegram, REACTION.confirmed));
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

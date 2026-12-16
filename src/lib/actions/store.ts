"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { westernDigits } from "@/lib/shop-order";
import type { FormState } from "./types";

// How a product appears in the public store. Kept apart from the stock form so
// that editing a price can never touch quantities.
const schema = z.object({
  id: z.string().min(1),
  shopVisible: z.boolean(),
  shopTitle: z.string().trim().max(120),
  shopSubtitle: z.string().trim().max(120),
  shopDescription: z.string().trim().max(2000),
  price: z.string().trim().max(12),
  costPrice: z.string().trim().max(12),
});

export async function updateStoreListing(formData: FormData): Promise<FormState> {
  await requireRole(["ADMIN"]);

  const parsed = schema.safeParse({
    id: formData.get("id"),
    shopVisible: formData.get("shopVisible") === "on",
    shopTitle: formData.get("shopTitle") ?? "",
    shopSubtitle: formData.get("shopSubtitle") ?? "",
    shopDescription: formData.get("shopDescription") ?? "",
    price: formData.get("price") ?? "",
    costPrice: formData.get("costPrice") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const d = parsed.data;

  const digits = westernDigits(d.price).replace(/[,\s]/g, "");
  if (digits !== "" && !/^\d{1,9}$/.test(digits)) return { error: "Price must be a whole number of dinars." };
  const price = digits === "" ? null : Number(digits);
  if (price !== null && price < 250) return { error: "Price looks too low. Write it in full, e.g. 25000." };
  if (d.shopVisible && price === null) return { error: "Set a price before showing it in the store." };

  const costDigits = westernDigits(d.costPrice).replace(/[,\s]/g, "");
  if (costDigits !== "" && !/^\d{1,9}$/.test(costDigits)) return { error: "Cost must be a whole number of dinars." };
  const costPrice = costDigits === "" ? null : Number(costDigits);

  await prisma.product.update({
    where: { id: d.id },
    data: {
      shopVisible: d.shopVisible,
      shopTitle: d.shopTitle || null,
      shopSubtitle: d.shopSubtitle || null,
      shopDescription: d.shopDescription || null,
      price,
      costPrice,
    },
  });

  revalidatePath("/dashboard/store");
  revalidatePath("/");
  return { ok: true };
}

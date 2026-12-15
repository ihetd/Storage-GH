"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireMoneyAccess } from "@/lib/rbac";
import { OWED_NAMES, digitsOnly, parseDay, todayBaghdad } from "@/lib/money";
import type { ActionResult, FormState } from "./types";

const amountSchema = z.coerce
  .number({ message: "Enter an amount" })
  .int("Whole dinars only")
  .positive("Amount must be more than 0")
  .max(2_000_000_000, "Amount is too large");

const entrySchema = z.object({
  direction: z.enum(["IN", "OUT"]),
  // Typed with thousands commas on the phone; strip them before parsing.
  amount: z.preprocess((v) => digitsOnly(String(v ?? "")), amountSchema),
  category: z.string().trim().min(1, "Pick or type a category").max(40),
  note: z.string().trim().max(300).optional(),
  date: z.string(),
  paidBy: z.enum(OWED_NAMES).optional(),
});

function revalidate() {
  revalidatePath("/money");
}

export async function saveMoneyEntry(formData: FormData): Promise<FormState> {
  const me = await requireMoneyAccess();

  const parsed = entrySchema.safeParse({
    direction: formData.get("direction"),
    amount: formData.get("amount"),
    category: formData.get("category"),
    note: formData.get("note") || undefined,
    date: formData.get("date"),
    paidBy: formData.get("paidBy") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const date = parseDay(parsed.data.date);
  if (!date) return { error: "Pick a date" };

  const data = {
    direction: parsed.data.direction,
    amount: parsed.data.amount,
    category: parsed.data.category,
    note: parsed.data.note || null,
    date,
    // Only money out can be paid by a partner.
    paidBy: parsed.data.direction === "OUT" ? (parsed.data.paidBy ?? null) : null,
  };
  const clearRepaid = data.paidBy === null ? { repaidAt: null } : {};

  const id = String(formData.get("id") || "");
  if (id && data.paidBy === null) {
    await prisma.moneyRepayment.deleteMany({ where: { entryId: id } });
  }
  if (id) {
    const { count } = await prisma.moneyEntry.updateMany({
      where: { id, deletedAt: null },
      data: { ...data, ...clearRepaid },
    });
    if (count === 0) return { error: "Entry not found" };
  } else {
    await prisma.moneyEntry.create({ data: { ...data, createdById: me.id } });
  }

  revalidate();
  return { ok: true };
}

// Hidden, not erased, so a mistake can be recovered from the database.
export async function deleteMoneyEntry(id: string): Promise<ActionResult> {
  await requireMoneyAccess();
  await prisma.moneyEntry.updateMany({
    where: { id, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  revalidate();
  return {};
}

export async function saveOpeningBalance(formData: FormData): Promise<FormState> {
  await requireMoneyAccess();

  const amount = z.coerce
    .number()
    .int("Whole dinars only")
    .min(0, "Amount can't be negative")
    .max(2_000_000_000, "Amount is too large")
    .safeParse(digitsOnly(String(formData.get("openingBalance") ?? "")) || "0");
  if (!amount.success) {
    return { error: amount.error.issues[0]?.message ?? "Invalid amount" };
  }
  const rawDate = String(formData.get("openingDate") || "");
  const openingDate = rawDate ? parseDay(rawDate) : null;
  if (rawDate && !openingDate) return { error: "Pick a valid date" };

  await prisma.moneySettings.upsert({
    where: { id: "main" },
    create: { id: "main", openingBalance: amount.data, openingDate },
    update: { openingBalance: amount.data, openingDate },
  });

  revalidate();
  return { ok: true };
}

// The shop paid a partner back for one expense: all of what is left, or part
// of it. Each repayment leaves the cash on its own day; when the total reaches
// the expense, the entry is marked fully repaid.
export async function repayPartner(id: string, rawAmount?: string): Promise<ActionResult> {
  await requireMoneyAccess();
  const entry = await prisma.moneyEntry.findFirst({
    where: { id, deletedAt: null, paidBy: { not: null }, repaidAt: null },
    select: { amount: true, repayments: { select: { amount: true } } },
  });
  if (!entry) return { error: "Already paid back" };
  const left = entry.amount - entry.repayments.reduce((s, r) => s + r.amount, 0);

  let amount = left;
  if (rawAmount !== undefined) {
    const parsed = amountSchema.safeParse(digitsOnly(rawAmount));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid amount" };
    if (parsed.data > left) return { error: `Only ${left.toLocaleString("en-US")} is left` };
    amount = parsed.data;
  }

  const today = new Date(`${todayBaghdad()}T00:00:00.000Z`);
  await prisma.$transaction([
    prisma.moneyRepayment.create({ data: { entryId: id, amount, date: today } }),
    ...(amount === left
      ? [prisma.moneyEntry.update({ where: { id }, data: { repaidAt: today } })]
      : []),
  ]);
  revalidate();
  return {};
}

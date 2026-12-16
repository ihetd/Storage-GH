import { cache } from "react";
import { prisma } from "@/lib/prisma";

// Everything the public storefront reads. A product is on sale only when it is
// switched on for the shop, has a price, and is real stock (not scheduled).
// These queries select customer-safe fields only: no quantities beyond what a
// size button needs, no Shopify ids, no user data.

export const DELIVERY_FEE = 5000;
const NEW_DAYS = 30;

const onSale = { shopVisible: true, scheduled: false, archived: false, price: { not: null } } as const;

const cardSelect = {
  id: true,
  name: true,
  shopTitle: true,
  shopSubtitle: true,
  price: true,
  imageUrl: true,
  createdAt: true,
  categoryId: true,
  variants: { select: { quantity: true } },
} as const;

export type ShopCard = {
  id: string;
  title: string;
  subtitle: string | null;
  price: number;
  imageUrl: string | null;
  isNew: boolean;
  soldOut: boolean;
  categoryId: string;
};

type CardRow = {
  id: string;
  name: string;
  shopTitle: string | null;
  shopSubtitle: string | null;
  price: number | null;
  imageUrl: string | null;
  createdAt: Date;
  categoryId: string;
  variants: { quantity: number }[];
};

function toCard(p: CardRow): ShopCard {
  return {
    id: p.id,
    title: p.shopTitle || p.name,
    subtitle: p.shopSubtitle,
    price: p.price ?? 0,
    imageUrl: p.imageUrl,
    isNew: Date.now() - p.createdAt.getTime() < NEW_DAYS * 86_400_000,
    soldOut: p.variants.every((v) => v.quantity <= 0),
    categoryId: p.categoryId,
  };
}

/** Categories that have at least one product on sale, in dashboard order. */
export const getShopCategories = cache(async () => {
  return prisma.category.findMany({
    where: { products: { some: onSale } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
});

export async function getShopCards(opts: { categoryId?: string; q?: string; take?: number } = {}) {
  const rows = await prisma.product.findMany({
    where: {
      ...onSale,
      ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
      ...(opts.q
        ? {
            OR: [
              { shopTitle: { contains: opts.q, mode: "insensitive" as const } },
              { name: { contains: opts.q, mode: "insensitive" as const } },
              { shopSubtitle: { contains: opts.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 60,
    select: cardSelect,
  });
  return rows.map(toCard);
}

export async function getShopProduct(id: string) {
  const p = await prisma.product.findFirst({
    where: { id, ...onSale },
    select: {
      ...cardSelect,
      shopDescription: true,
      attributeLabel: true,
      category: { select: { id: true, name: true } },
      variants: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, label: true, quantity: true },
      },
    },
  });
  if (!p) return null;
  return {
    ...toCard(p),
    description: p.shopDescription,
    category: p.category,
    // The customer learns only whether a size can be bought, never the count.
    sizes: p.variants.map((v) => ({ id: v.id, label: v.label, available: v.quantity > 0 })),
  };
}

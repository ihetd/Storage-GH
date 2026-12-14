import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductCard } from "@/components/shop/product-card";
import { getShopCards, getShopCategories } from "@/lib/shop";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const category = (await getShopCategories()).find((c) => c.id === id);
  return { title: category?.name ?? "القسم" };
}

export default async function CategoryPage({ params }: Props) {
  const { id } = await params;
  const category = (await getShopCategories()).find((c) => c.id === id);
  if (!category) notFound();
  const cards = await getShopCards({ categoryId: id, take: 120 });

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-bold text-gold sm:text-3xl">{category.name}</h1>
      <p className="mt-1 text-sm text-olive">{cards.length} منتج</p>
      <ul className="mt-6 grid grid-cols-2 gap-x-2 gap-y-8 sm:grid-cols-3 sm:gap-x-3 lg:grid-cols-4">
        {cards.map((c, i) => (
          <li key={c.id}>
            <ProductCard
              card={c}
              priority={i < 4}
              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

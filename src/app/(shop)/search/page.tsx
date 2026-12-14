import type { Metadata } from "next";
import { ProductCard } from "@/components/shop/product-card";
import { getShopCards } from "@/lib/shop";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "بحث" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const q = ((await searchParams).q ?? "").trim().slice(0, 60);
  const cards = q ? await getShopCards({ q, take: 60 }) : [];

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-bold text-gold sm:text-3xl">بحث</h1>
      <form action="/search" role="search" className="mt-5 flex max-w-xl gap-2">
        <label htmlFor="q" className="sr-only">
          اكتب اسم المنتج
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="هودي، شورت، تيشيرت"
          enterKeyHint="search"
          className="min-h-12 w-full rounded-sm border border-edge bg-raised px-4 text-base text-cream outline-none placeholder:text-cream/55 focus-visible:border-gold/60 focus-visible:ring-2 focus-visible:ring-gold/20"
        />
        <button
          type="submit"
          className="min-h-12 shrink-0 rounded-sm bg-cream px-6 text-base font-bold text-ink transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          بحث
        </button>
      </form>
      {q && cards.length === 0 ? (
        <p className="mt-10 text-cream/80">ما لكينا شي بهذا الاسم. جرّب كلمة ثانية.</p>
      ) : null}
      <ul className="mt-8 grid grid-cols-2 gap-x-2 gap-y-8 sm:grid-cols-3 sm:gap-x-3 lg:grid-cols-4">
        {cards.map((c) => (
          <li key={c.id}>
            <ProductCard card={c} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" />
          </li>
        ))}
      </ul>
    </div>
  );
}

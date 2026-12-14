import Image from "next/image";
import Link from "next/link";
import { ProductRow } from "@/components/shop/product-row";
import { getShopCards, getShopCategories } from "@/lib/shop";

// Stock and prices must be current, so this page is rendered per request.
export const dynamic = "force-dynamic";

export default async function ShopHome() {
  const [categories, all] = await Promise.all([getShopCategories(), getShopCards({ take: 120 })]);
  const newest = all.slice(0, 10);

  return (
    <>
      <section className="bg-maroon">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center gap-6 px-4 py-12 text-center sm:flex-row sm:justify-between sm:px-8 sm:py-16 sm:text-start">
          <div>
            <h1 className="text-4xl font-bold leading-tight text-cream sm:text-6xl">لبس جم عراقي</h1>
            <p className="mt-3 text-lg text-cream/85">أسود ونظيف. تتمرن بيه وتطلع بيه.</p>
            {newest.length > 0 ? (
              <Link
                href="#new"
                className="mt-7 inline-flex min-h-12 items-center rounded-sm bg-cream px-7 text-base font-bold text-ink transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream focus-visible:ring-offset-2 focus-visible:ring-offset-maroon"
              >
                تسوّق الجديد
              </Link>
            ) : null}
          </div>
          <Image
            src="/shop/emblem-ivory.svg"
            alt=""
            width={300}
            height={326}
            priority
            unoptimized
            className="order-first h-auto w-40 sm:order-none sm:w-64"
          />
        </div>
      </section>

      {all.length === 0 ? (
        <p className="px-4 py-24 text-center text-lg text-cream/80">المنتجات تنزل قريباً.</p>
      ) : (
        <>
          <div id="new" className="scroll-mt-32">
            <ProductRow title="وصل جديد" cards={newest} priority />
          </div>
          {categories.map((c) => (
            <ProductRow
              key={c.id}
              title={c.name}
              href={`/c/${c.id}`}
              cards={all.filter((p) => p.categoryId === c.id).slice(0, 10)}
            />
          ))}
        </>
      )}
    </>
  );
}

import Image from "next/image";
import Link from "next/link";
import { getShopCategories } from "@/lib/shop";
import { CartLink } from "./cart-link";
import { SearchIcon } from "./icons";

// Sections on one side, the wordmark in the middle, search and cart on the
// other. On a phone the sections move to their own row that scrolls sideways.
export async function ShopHeader() {
  const categories = await getShopCategories();
  const link =
    "whitespace-nowrap text-[0.9375rem] text-cream/85 transition hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60";

  return (
    <header className="sticky top-0 z-30 border-b border-edge bg-ink/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="mx-auto grid h-16 max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:h-20 sm:px-8">
        <nav aria-label="الأقسام" className="hidden gap-7 lg:flex">
          {categories.map((c) => (
            <Link key={c.id} href={`/c/${c.id}`} className={link}>
              {c.name}
            </Link>
          ))}
        </nav>
        <span className="lg:hidden" />
        <Link
          href="/"
          aria-label="GYMHOOD، الصفحة الرئيسية"
          className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          <Image
            src="/brand/wordmark-sand.svg"
            alt="GYMHOOD"
            width={150}
            height={28}
            priority
            unoptimized
            className="h-6 w-auto sm:h-7"
          />
        </Link>
        <div className="flex items-center justify-end gap-1">
          <Link
            href="/search"
            aria-label="بحث"
            className="inline-flex size-11 items-center justify-center rounded-full text-cream transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
          >
            <SearchIcon />
          </Link>
          <CartLink />
        </div>
      </div>
      {categories.length > 0 ? (
        <nav
          aria-label="الأقسام"
          className="flex gap-6 overflow-x-auto border-t border-edge px-4 py-3 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
        >
          {categories.map((c) => (
            <Link key={c.id} href={`/c/${c.id}`} className={link}>
              {c.name}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}

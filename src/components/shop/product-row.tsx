"use client";

import Link from "next/link";
import { useRef } from "react";
import type { ShopCard } from "@/lib/shop";
import { ChevronIcon } from "./icons";
import { ProductCard } from "./product-card";

// A titled row of cards that slides sideways: swipe on a phone, arrows on a
// computer. The cards are real links in normal flow, so it works without JS.
export function ProductRow({
  title,
  href,
  cards,
  priority,
}: {
  title: string;
  href?: string;
  cards: ShopCard[];
  priority?: boolean;
}) {
  const track = useRef<HTMLUListElement>(null);

  function slide(forward: boolean) {
    const el = track.current;
    if (!el) return;
    // In a right-to-left page "forward" is towards the left.
    const step = el.clientWidth * 0.8 * (forward ? -1 : 1);
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: step, behavior: smooth ? "smooth" : "auto" });
  }

  if (cards.length === 0) return null;

  const arrow =
    "hidden size-11 items-center justify-center rounded-full text-cream transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 sm:inline-flex";

  return (
    <section className="py-8 sm:py-12">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-8">
        <div className="flex items-baseline gap-4">
          <h2 className="text-xl font-bold text-gold sm:text-2xl">{title}</h2>
          {href ? (
            <Link
              href={href}
              className="text-sm text-cream/80 underline underline-offset-4 hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            >
              عرض الكل
            </Link>
          ) : null}
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={() => slide(false)} className={arrow} aria-label="السابق">
            <ChevronIcon dir="right" />
          </button>
          <button type="button" onClick={() => slide(true)} className={arrow} aria-label="التالي">
            <ChevronIcon dir="left" />
          </button>
        </div>
      </div>
      <ul
        ref={track}
        className="mx-auto mt-5 flex max-w-[1440px] snap-x snap-mandatory gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:gap-3 sm:px-8 [&::-webkit-scrollbar]:hidden"
      >
        {cards.map((c, i) => (
          <li
            key={c.id}
            className="w-[62%] shrink-0 snap-start scroll-ms-4 sm:w-[31%] sm:scroll-ms-8 lg:w-[19.2%]"
          >
            <ProductCard
              card={c}
              priority={priority && i < 2}
              sizes="(min-width: 1024px) 20vw, (min-width: 640px) 31vw, 62vw"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

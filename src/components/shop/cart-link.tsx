"use client";

import Link from "next/link";
import { BagIcon } from "./icons";
import { useCart } from "./cart";

export function CartLink() {
  const count = useCart().reduce((a, l) => a + l.qty, 0);
  return (
    <Link
      href="/cart"
      aria-label={count ? `السلة، ${count} قطعة` : "السلة"}
      className="relative inline-flex size-11 items-center justify-center rounded-full text-cream transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
    >
      <BagIcon />
      {count ? (
        <span className="absolute end-0.5 top-0.5 flex min-w-5 items-center justify-center rounded-full bg-cream px-1 text-xs font-bold leading-5 text-ink tabular-nums">
          {count}
        </span>
      ) : null}
    </Link>
  );
}

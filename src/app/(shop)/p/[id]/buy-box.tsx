"use client";

import Link from "next/link";
import { useState } from "react";
import { addToCart } from "@/components/shop/cart";

type Size = { id: string; label: string; available: boolean };

// Pick a size, then add to the cart. Sold-out sizes stay visible but can't be
// picked, so the customer sees the full range.
export function BuyBox({
  product,
  sizes,
  sizeLabel,
}: {
  product: { id: string; title: string; subtitle: string | null; price: number; imageUrl: string | null };
  sizes: Size[];
  sizeLabel: string;
}) {
  const only = sizes.length === 1 && sizes[0].available ? sizes[0].id : null;
  const [picked, setPicked] = useState<string | null>(only);
  const [added, setAdded] = useState(false);
  const [needSize, setNeedSize] = useState(false);
  const soldOut = sizes.every((s) => !s.available);

  function add() {
    const size = sizes.find((s) => s.id === picked);
    if (!size) {
      setNeedSize(true);
      return;
    }
    addToCart({
      variantId: size.id,
      productId: product.id,
      title: product.title,
      subtitle: product.subtitle,
      size: size.label,
      price: product.price,
      imageUrl: product.imageUrl,
    });
    setAdded(true);
  }

  return (
    <div className="mt-8">
      <fieldset>
        <legend className="text-sm font-medium text-cream">{sizeLabel}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {sizes.map((s) => (
            <label
              key={s.id}
              className={
                "relative inline-flex min-h-12 min-w-14 cursor-pointer items-center justify-center rounded-sm border px-4 text-base font-medium transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold/60 motion-reduce:transition-none " +
                (!s.available
                  ? "cursor-not-allowed border-edge text-cream/35 line-through"
                  : picked === s.id
                    ? "border-cream bg-cream text-ink"
                    : "border-edge text-cream hover:border-cream/60")
              }
            >
              <input
                type="radio"
                name="size"
                value={s.id}
                disabled={!s.available}
                checked={picked === s.id}
                onChange={() => {
                  setPicked(s.id);
                  setNeedSize(false);
                  setAdded(false);
                }}
                className="sr-only"
              />
              <span dir="ltr">{s.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <p role="alert" className="mt-3 min-h-6 text-sm text-warn">
        {needSize ? "اختر القياس أولاً." : ""}
      </p>

      <button
        type="button"
        onClick={add}
        disabled={soldOut}
        className="mt-1 inline-flex min-h-14 w-full items-center justify-center rounded-sm bg-cream px-6 text-base font-bold text-ink transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink disabled:cursor-not-allowed disabled:bg-raised disabled:text-cream/50"
      >
        {soldOut ? "نفد" : "أضف للسلة"}
      </button>

      <div aria-live="polite" className="mt-3 min-h-12">
        {added ? (
          <Link
            href="/cart"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-sm border border-gold/60 px-6 text-base font-medium text-gold transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
          >
            تمت الإضافة. عرض السلة
          </Link>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import Image from "next/image";
import Link from "next/link";
import { isOptimizablePhoto } from "@/components/product-photo";
import { setQty, useCart } from "@/components/shop/cart";
import { formatPrice } from "@/components/shop/price";

export function CartView({ deliveryFee }: { deliveryFee: number }) {
  const lines = useCart();
  const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);

  if (lines.length === 0) {
    return (
      <div className="mt-10">
        <p className="text-lg text-cream/85">سلتك فارغة.</p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-12 items-center rounded-sm bg-cream px-7 text-base font-bold text-ink transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          تسوّق الآن
        </Link>
      </div>
    );
  }

  const step =
    "inline-flex size-11 items-center justify-center text-lg text-cream transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/60";

  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_22rem]">
      <ul className="divide-y divide-edge border-y border-edge">
        {lines.map((l) => (
          <li key={l.variantId} className="flex gap-4 py-5">
            <Link
              href={`/p/${l.productId}`}
              className="relative aspect-[4/5] w-24 shrink-0 overflow-hidden rounded-sm bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            >
              {l.imageUrl ? (
                <Image
                  src={l.imageUrl}
                  alt=""
                  fill
                  sizes="96px"
                  unoptimized={!isOptimizablePhoto(l.imageUrl)}
                  className="object-cover"
                />
              ) : null}
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="text-[0.9375rem] font-medium leading-snug text-cream">{l.title}</h2>
              <p className="mt-0.5 text-sm text-olive">
                {l.subtitle ? `${l.subtitle} · ` : ""}
                القياس <bdi dir="ltr">{l.size}</bdi>
              </p>
              <p className="mt-1 text-[0.9375rem] tabular-nums text-cream">
                <bdi>{formatPrice(l.price)}</bdi>
              </p>
              <div className="mt-auto flex items-center justify-between pt-3">
                <div className="inline-flex items-center rounded-sm border border-edge">
                  <button
                    type="button"
                    className={step}
                    onClick={() => setQty(l.variantId, l.qty - 1)}
                    aria-label={`إنقاص ${l.title}`}
                  >
                    −
                  </button>
                  <span className="min-w-8 text-center tabular-nums" aria-live="polite">
                    {l.qty}
                  </span>
                  <button
                    type="button"
                    className={step}
                    onClick={() => setQty(l.variantId, l.qty + 1)}
                    aria-label={`زيادة ${l.title}`}
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setQty(l.variantId, 0)}
                  className="min-h-11 px-2 text-sm text-olive underline underline-offset-4 hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                >
                  حذف
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <section aria-label="المجموع" className="h-fit rounded-sm border border-edge bg-surface p-5">
        <dl className="space-y-3 text-[0.9375rem]">
          <div className="flex justify-between">
            <dt className="text-cream/85">المنتجات</dt>
            <dd className="tabular-nums">
              {formatPrice(subtotal)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-cream/85">التوصيل</dt>
            <dd className="tabular-nums">
              {formatPrice(deliveryFee)}
            </dd>
          </div>
          <div className="flex justify-between border-t border-edge pt-3 text-lg font-bold text-gold">
            <dt>المجموع</dt>
            <dd className="tabular-nums">
              {formatPrice(subtotal + deliveryFee)}
            </dd>
          </div>
        </dl>
        <Link
          href="/checkout"
          className="mt-5 inline-flex min-h-14 w-full items-center justify-center rounded-sm bg-cream px-6 text-base font-bold text-ink transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          إتمام الطلب
        </Link>
        <p className="mt-3 text-center text-sm text-olive">الدفع عند الاستلام</p>
      </section>
    </div>
  );
}

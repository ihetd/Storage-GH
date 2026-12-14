"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { clearCart, setQty, useCart } from "@/components/shop/cart";
import { formatPrice } from "@/components/shop/price";
import { placeOrder } from "@/lib/actions/shop-orders";
import { GOVERNORATES } from "@/lib/shop-order";

const field =
  "mt-1.5 min-h-12 w-full rounded-sm border border-edge bg-raised px-4 text-base text-cream outline-none placeholder:text-cream/55 focus-visible:border-gold/60 focus-visible:ring-2 focus-visible:ring-gold/20";
const label = "block text-sm font-medium text-cream";

export function CheckoutForm({ deliveryFee }: { deliveryFee: number }) {
  const lines = useCart();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ number: number; total: number } | null>(null);
  const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);

  if (done) {
    return (
      <div className="mt-8 max-w-xl" role="status">
        <h2 className="text-2xl font-bold text-gold">تم استلام طلبك</h2>
        <p className="mt-3 text-lg text-cream">
          رقم الطلب <bdi dir="ltr" className="font-bold tabular-nums">#{done.number}</bdi>
        </p>
        <p className="mt-2 text-cream/85">
          المبلغ عند الاستلام <bdi className="tabular-nums">{formatPrice(done.total)}</bdi>. سنتواصل معك
          على الواتساب لتأكيد الطلب.
        </p>
        <Link
          href="/"
          className="mt-7 inline-flex min-h-12 items-center rounded-sm bg-cream px-7 text-base font-bold text-ink transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          رجوع للمتجر
        </Link>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="mt-10">
        <p className="text-lg text-cream/85">سلتك فارغة.</p>
        <Link href="/" className="mt-4 inline-block text-gold underline underline-offset-4">
          تسوّق الآن
        </Link>
      </div>
    );
  }

  function submit(formData: FormData) {
    setError(null);
    start(async () => {
      try {
        const res = await placeOrder({
          name: String(formData.get("name") ?? ""),
          phone: String(formData.get("phone") ?? ""),
          governorate: String(formData.get("governorate") ?? "") as (typeof GOVERNORATES)[number],
          address: String(formData.get("address") ?? ""),
          note: String(formData.get("note") ?? ""),
          website: String(formData.get("website") ?? ""),
          lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty })),
        });
        if (res.ok) {
          clearCart();
          setDone({ number: res.number, total: res.total });
          window.scrollTo({ top: 0 });
        } else {
          res.soldOut?.forEach((id) => setQty(id, 0));
          setError(res.error);
        }
      } catch {
        setError("تعذّر إرسال الطلب. تحقق من الاتصال وحاول مرة أخرى.");
      }
    });
  }

  return (
    <form action={submit} className="mt-8 grid gap-10 lg:grid-cols-[1fr_22rem]">
      <div className="max-w-xl space-y-5">
        <div>
          <label htmlFor="name" className={label}>
            الاسم
          </label>
          <input id="name" name="name" required minLength={2} maxLength={80} autoComplete="name" className={field} />
        </div>
        <div>
          <label htmlFor="phone" className={label}>
            رقم الموبايل
          </label>
          <input
            id="phone"
            name="phone"
            required
            type="tel"
            inputMode="tel"
            dir="ltr"
            autoComplete="tel"
            placeholder="07712345678"
            className={`${field} text-start`}
          />
        </div>
        <div>
          <label htmlFor="governorate" className={label}>
            المحافظة
          </label>
          <select id="governorate" name="governorate" required defaultValue="" className={field}>
            <option value="" disabled>
              اختر المحافظة
            </option>
            {GOVERNORATES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="address" className={label}>
            العنوان
          </label>
          <input
            id="address"
            name="address"
            required
            minLength={4}
            maxLength={300}
            autoComplete="street-address"
            placeholder="المنطقة وأقرب نقطة دالة"
            className={field}
          />
        </div>
        <div>
          <label htmlFor="note" className={label}>
            ملاحظة <span className="font-normal text-olive">(اختياري)</span>
          </label>
          <input id="note" name="note" maxLength={300} className={field} />
        </div>
        <div className="hidden" aria-hidden="true">
          <label htmlFor="website">Website</label>
          <input id="website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
      </div>

      <section aria-label="ملخص الطلب" className="h-fit rounded-sm border border-edge bg-surface p-5">
        <ul className="space-y-3 text-[0.9375rem]">
          {lines.map((l) => (
            <li key={l.variantId} className="flex justify-between gap-3">
              <span className="text-cream/90">
                {l.title} <bdi dir="ltr" className="text-olive">{l.size}</bdi>
                {l.qty > 1 ? <bdi dir="ltr" className="text-olive"> ×{l.qty}</bdi> : null}
              </span>
              <span className="shrink-0 tabular-nums">
                {formatPrice(l.price * l.qty)}
              </span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-3 border-t border-edge pt-4 text-[0.9375rem]">
          <div className="flex justify-between">
            <dt className="text-cream/85">التوصيل</dt>
            <dd className="tabular-nums">
              {formatPrice(deliveryFee)}
            </dd>
          </div>
          <div className="flex justify-between text-lg font-bold text-gold">
            <dt>المجموع</dt>
            <dd className="tabular-nums">
              {formatPrice(subtotal + deliveryFee)}
            </dd>
          </div>
        </dl>
        <p role="alert" className="mt-4 text-sm text-warn empty:hidden">
          {error}
        </p>
        <button
          type="submit"
          disabled={pending}
          className="mt-4 inline-flex min-h-14 w-full items-center justify-center rounded-sm bg-cream px-6 text-base font-bold text-ink transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-wait disabled:opacity-70"
        >
          {pending ? "جارٍ إرسال الطلب" : "تأكيد الطلب"}
        </button>
        <p className="mt-3 text-center text-sm text-olive">الدفع عند الاستلام</p>
      </section>
    </form>
  );
}

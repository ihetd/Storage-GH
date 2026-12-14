import type { Metadata } from "next";
import { DELIVERY_FEE } from "@/lib/shop";
import { CheckoutForm } from "./checkout-form";

export const metadata: Metadata = { title: "إتمام الطلب", robots: { index: false } };

export default function CheckoutPage() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-bold text-gold sm:text-3xl">إتمام الطلب</h1>
      <CheckoutForm deliveryFee={DELIVERY_FEE} />
    </div>
  );
}

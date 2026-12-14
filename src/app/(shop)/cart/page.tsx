import type { Metadata } from "next";
import { DELIVERY_FEE } from "@/lib/shop";
import { CartView } from "./cart-view";

export const metadata: Metadata = { title: "السلة" };

export default function CartPage() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="text-2xl font-bold text-gold sm:text-3xl">السلة</h1>
      <CartView deliveryFee={DELIVERY_FEE} />
    </div>
  );
}

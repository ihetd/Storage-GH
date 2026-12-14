import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isOptimizablePhoto } from "@/components/product-photo";
import { formatPrice } from "@/components/shop/price";
import { DELIVERY_FEE, getShopProduct } from "@/lib/shop";
import { BuyBox } from "./buy-box";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getShopProduct((await params).id);
  return { title: product?.title ?? "المنتج" };
}

export default async function ProductPage({ params }: Props) {
  const product = await getShopProduct((await params).id);
  if (!product) notFound();

  return (
    <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-6 sm:px-8 sm:py-10 md:grid-cols-2 md:gap-12">
      <div className="relative aspect-[4/5] overflow-hidden rounded-sm bg-surface">
        {product.imageUrl ? (
          <Image
            src={product.imageUrl}
            alt={product.title}
            fill
            priority
            sizes="(min-width: 768px) 50vw, 100vw"
            unoptimized={!isOptimizablePhoto(product.imageUrl)}
            className="object-cover"
          />
        ) : null}
      </div>

      <div className="md:max-w-md md:pt-4">
        <Link
          href={`/c/${product.category.id}`}
          className="text-sm text-olive underline underline-offset-4 hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          {product.category.name}
        </Link>
        <h1 className="mt-3 text-2xl font-bold leading-snug text-gold sm:text-3xl">{product.title}</h1>
        {product.subtitle ? <p className="mt-1 text-olive">{product.subtitle}</p> : null}
        <p className="mt-4 text-xl font-medium tabular-nums text-cream">
          <bdi>{formatPrice(product.price)}</bdi>
        </p>

        <BuyBox
          product={{
            id: product.id,
            title: product.title,
            subtitle: product.subtitle,
            price: product.price,
            imageUrl: product.imageUrl,
          }}
          sizes={product.sizes}
          sizeLabel="القياس"
        />

        <ul className="mt-6 space-y-2 border-t border-edge pt-6 text-sm text-cream/85">
          <li>الدفع عند الاستلام.</li>
          <li>
            التوصيل <bdi dir="ltr">{formatPrice(DELIVERY_FEE)}</bdi> لكل المحافظات.
          </li>
        </ul>

        {product.description ? (
          <p className="mt-6 whitespace-pre-line leading-relaxed text-cream/85">{product.description}</p>
        ) : null}
      </div>
    </div>
  );
}

import Image from "next/image";
import Link from "next/link";
import { isOptimizablePhoto } from "@/components/product-photo";
import type { ShopCard } from "@/lib/shop";
import { formatPrice } from "./price";

// One product (one colour) as a tall photo card: photo, tag, name, fit and
// colour, price.
export function ProductCard({ card, sizes, priority }: { card: ShopCard; sizes: string; priority?: boolean }) {
  return (
    <Link
      href={`/p/${card.id}`}
      className="group block rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
    >
      <div className="relative aspect-[4/5] overflow-hidden rounded-sm bg-surface">
        {card.imageUrl ? (
          <Image
            src={card.imageUrl}
            alt=""
            fill
            sizes={sizes}
            priority={priority}
            unoptimized={!isOptimizablePhoto(card.imageUrl)}
            className="object-cover transition duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        ) : null}
        {card.soldOut ? (
          <span className="absolute bottom-3 start-3 rounded-sm bg-ink/85 px-2 py-1 text-xs font-medium text-cream">
            خلص
          </span>
        ) : card.isNew ? (
          <span className="absolute bottom-3 start-3 rounded-sm bg-cream px-2 py-1 text-xs font-medium text-ink">
            جديد
          </span>
        ) : null}
      </div>
      <h3 className="mt-3 text-[0.9375rem] font-medium leading-snug text-cream">{card.title}</h3>
      {card.subtitle ? <p className="mt-0.5 text-sm text-olive">{card.subtitle}</p> : null}
      <p className="mt-2 text-[0.9375rem] font-medium tabular-nums text-cream">
        <bdi>{formatPrice(card.price)}</bdi>
      </p>
    </Link>
  );
}

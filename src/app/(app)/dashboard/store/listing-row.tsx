"use client";

import { useState } from "react";
import { updateStoreListing } from "@/lib/actions/store";
import { useFormAction } from "@/lib/use-form-action";
import { ProductPhoto } from "@/components/product-photo";
import { btnPrimary, inputClass } from "@/components/ui";
import { formatIQD } from "@/lib/money";

export type Listing = {
  id: string;
  name: string;
  category: string;
  imageUrl: string | null;
  stock: number;
  shopVisible: boolean;
  shopTitle: string | null;
  shopSubtitle: string | null;
  shopDescription: string | null;
  price: number | null;
  costPrice: number | null;
};

const small = "mb-1 block text-xs font-medium text-cream/60";

// One product is one line: name, price and cost. Tapping it opens the fields,
// so a long list stays short enough to scan.
export function ListingRow({ listing }: { listing: Listing }) {
  const [saved, setSaved] = useState(false);
  const { run, pending, error } = useFormAction(updateStoreListing, () => setSaved(true));
  const onSale = listing.shopVisible && listing.price !== null;

  return (
    <details className="group border-b border-edge last:border-b-0">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
        {listing.imageUrl ? (
          <ProductPhoto src={listing.imageUrl} alt="" size={44} className="size-11 shrink-0 rounded-md object-cover" />
        ) : (
          <div className="size-11 shrink-0 rounded-md bg-raised" />
        )}
        <div className="min-w-0 flex-1">
          <p dir="auto" className="truncate text-left text-sm font-medium text-cream">{listing.name}</p>
          <p className="truncate text-xs tabular-nums text-cream/60">
            {listing.price === null ? "No price" : formatIQD(listing.price)}
            {listing.costPrice === null ? null : ` · cost ${formatIQD(listing.costPrice)}`}
            {` · ${listing.stock} in stock`}
          </p>
        </div>
        {onSale ? <span className="shrink-0 rounded-full bg-ok-edge/60 px-2 py-0.5 text-xs font-medium text-ok">On sale</span> : null}
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4 shrink-0 text-cream/50 transition-transform group-open:rotate-180 motion-reduce:transition-none">
          <path d="m5 7.5 5 5 5-5" />
        </svg>
      </summary>
      <form action={run} onChange={() => setSaved(false)} className="grid gap-3 px-4 pb-4 sm:grid-cols-4 sm:items-end">
        <input type="hidden" name="id" value={listing.id} />
        <div>
          <label className={small} htmlFor={`t-${listing.id}`}>
            Store name (Arabic)
          </label>
          <input id={`t-${listing.id}`} name="shopTitle" dir="auto" defaultValue={listing.shopTitle ?? ""} placeholder={listing.name} className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`s-${listing.id}`}>
            Fit · colour
          </label>
          <input id={`s-${listing.id}`} name="shopSubtitle" dir="auto" defaultValue={listing.shopSubtitle ?? ""} placeholder="أوفر سايز · أسود" className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`p-${listing.id}`}>
            Price (IQD)
          </label>
          <input id={`p-${listing.id}`} name="price" inputMode="numeric" defaultValue={listing.price ?? ""} placeholder="25000" className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`c-${listing.id}`}>
            Cost (IQD)
          </label>
          <input id={`c-${listing.id}`} name="costPrice" inputMode="numeric" defaultValue={listing.costPrice ?? ""} className={inputClass} />
        </div>
        <div className="sm:col-span-4">
          <label className={small} htmlFor={`d-${listing.id}`}>
            Description
          </label>
          <textarea id={`d-${listing.id}`} name="shopDescription" dir="auto" rows={2} defaultValue={listing.shopDescription ?? ""} className={inputClass} />
        </div>
        <div className="flex items-center justify-between gap-3 sm:col-span-4">
          <label className="inline-flex min-h-11 items-center gap-2 text-sm text-cream/90">
            <input type="checkbox" name="shopVisible" defaultChecked={listing.shopVisible} className="size-5 accent-[var(--color-gold)]" />
            Show in the store
          </label>
          <span className="flex items-center gap-3">
            <span aria-live="polite" className="text-sm">
              {error ? <span className="text-danger">{error}</span> : saved ? <span className="text-ok">Saved</span> : null}
            </span>
            <button type="submit" disabled={pending} className={btnPrimary}>
              {pending ? "Saving" : "Save"}
            </button>
          </span>
        </div>
      </form>
    </details>
  );
}

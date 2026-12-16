"use client";

import { useState } from "react";
import { updateStoreListing } from "@/lib/actions/store";
import { useFormAction } from "@/lib/use-form-action";
import { ProductPhoto } from "@/components/product-photo";
import { btnPrimary, inputClass } from "@/components/ui";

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

export function ListingRow({ listing }: { listing: Listing }) {
  const [saved, setSaved] = useState(false);
  const { run, pending, error } = useFormAction(updateStoreListing, () => setSaved(true));

  return (
    <form
      action={run}
      onChange={() => setSaved(false)}
      className="grid gap-3 border-b border-edge p-4 last:border-b-0 sm:grid-cols-[1fr_1fr_9rem] sm:items-end"
    >
      <input type="hidden" name="id" value={listing.id} />
      <div className="flex min-w-0 items-center gap-3 sm:col-span-2">
        {listing.imageUrl ? (
          <ProductPhoto src={listing.imageUrl} alt="" size={44} className="size-11 rounded-md object-cover" />
        ) : (
          <div className="size-11 rounded-md bg-raised" />
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-cream">{listing.name}</p>
          <p className="text-xs text-olive">
            {listing.category} · {listing.stock} in stock
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <label className="inline-flex min-h-11 items-center gap-2 text-sm text-cream/90">
          <input
            type="checkbox"
            name="shopVisible"
            defaultChecked={listing.shopVisible}
            className="size-5 accent-[var(--color-gold)]"
          />
          Show
        </label>
        <button type="submit" disabled={pending} className={btnPrimary}>
          {pending ? "Saving" : "Save"}
        </button>
      </div>
      <div>
        <label className={small} htmlFor={`t-${listing.id}`}>
          Store name (Arabic)
        </label>
        <input
          id={`t-${listing.id}`}
          name="shopTitle"
          dir="auto"
          defaultValue={listing.shopTitle ?? ""}
          placeholder={listing.name}
          className={inputClass}
        />
      </div>
      <div>
        <label className={small} htmlFor={`s-${listing.id}`}>
          Fit · colour
        </label>
        <input
          id={`s-${listing.id}`}
          name="shopSubtitle"
          dir="auto"
          defaultValue={listing.shopSubtitle ?? ""}
          placeholder="أوفر سايز · أسود"
          className={inputClass}
        />
      </div>
      <div>
        <label className={small} htmlFor={`p-${listing.id}`}>
          Price (IQD)
        </label>
        <input
          id={`p-${listing.id}`}
          name="price"
          inputMode="numeric"
          defaultValue={listing.price ?? ""}
          placeholder="25000"
          className={inputClass}
        />
      </div>
      <div>
        <label className={small} htmlFor={`c-${listing.id}`}>
          Cost (IQD)
        </label>
        <input
          id={`c-${listing.id}`}
          name="costPrice"
          inputMode="numeric"
          defaultValue={listing.costPrice ?? ""}
          className={inputClass}
        />
      </div>
      <details className="sm:col-span-3">
        <summary className="cursor-pointer py-3 text-sm text-olive hover:text-cream sm:py-0 sm:text-xs">Description</summary>
        <textarea
          name="shopDescription"
          dir="auto"
          rows={3}
          defaultValue={listing.shopDescription ?? ""}
          aria-label="Description"
          className={`${inputClass} mt-2`}
        />
      </details>
      <p aria-live="polite" className="text-sm sm:col-span-3 empty:hidden">
        {error ? <span className="text-danger">{error}</span> : saved ? <span className="text-ok">Saved.</span> : null}
      </p>
    </form>
  );
}

"use client";

import { btnSecondary, inputClass } from "@/components/ui";
import { closestProducts, sameSize } from "@/lib/orders/suggest";
import { useCatalog, type CatalogProduct } from "./catalog";

export type Line = {
  key: number;
  productId: string;
  variantId: string;
  qty: number;
  /** What the message called this product, and the size it gave, when the row came from a message. */
  asked?: string;
  size?: string | null;
};

export const emptyLine = (key: number): Line => ({ key, productId: "", variantId: "", qty: 1 });
export const pickedItems = (lines: Line[]) => lines.filter((l) => l.variantId).map((l) => ({ variantId: l.variantId, qty: l.qty }));

/**
 * Rows of product, size and quantity picked from stock.
 * `held` is what this order already took (size id -> pieces): those pieces
 * count as available to it, so a size that shows 0 on the shelf can stay.
 */
export function ItemPicker({
  lines,
  onChange,
  held = {},
}: {
  lines: Line[];
  onChange: (lines: Line[]) => void;
  held?: Record<string, number>;
}) {
  const { catalog: everything } = useCatalog();
  // Only what can actually be sent: a product with nothing on the shelf is left
  // out of the list and the suggestions (it returns by itself when restocked).
  // Pieces this order already holds count as on the shelf for it.
  const catalog = everything.filter((p) => p.variants.some((v) => v.quantity + (held[v.id] ?? 0) > 0));
  const update = (key: number, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  // Choosing a product also sets the size the message asked for, when that size is on the shelf.
  const choose = (l: Line, product: CatalogProduct | undefined) => {
    const wanted = l.size ? product?.variants.find((v) => sameSize(v.label, l.size!) && v.quantity + (held[v.id] ?? 0) >= 1) : undefined;
    update(l.key, { productId: product?.id ?? "", variantId: wanted?.id ?? "" });
  };

  return (
    <>
      {lines.map((l, n) => {
        const product = catalog.find((p) => p.id === l.productId);
        const options = l.asked ? closestProducts(l.asked, catalog, 4) : [];
        const sizeMissing = !!l.size && !!product && !l.variantId;
        return (
          // Each product of the message is its own box, so the rows of a
          // three-product order cannot be mistaken for one another.
          <div key={l.key} className={l.asked ? "space-y-2 rounded-lg border border-edge bg-ink/40 p-2.5" : undefined}>
            {l.asked ? (
              <div className="space-y-1.5">
                <p className="text-sm text-cream">
                  <span className="mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-raised px-1 text-[11px] font-semibold text-gold">{n + 1}</span>
                  <span className="text-xs text-olive">Message says: </span>
                  <bdi dir="auto" className="font-semibold">
                    {l.asked}
                  </bdi>
                  {l.size ? <span className="ml-2 rounded bg-raised px-1.5 py-0.5 text-xs font-semibold text-gold">{l.size.toUpperCase()}</span> : null}
                </p>
                {options.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {options.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        dir="auto"
                        aria-pressed={l.productId === p.id}
                        onClick={() => choose(l, p)}
                        className="min-h-9 rounded-full border border-edge px-3 py-1 text-xs text-cream hover:border-gold aria-pressed:border-gold aria-pressed:bg-raised aria-pressed:text-gold"
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-warn-soft">Nothing in stock looks like this. Pick it from the list, or it is out of stock.</p>
                )}
              </div>
            ) : null}
          <div className="grid grid-cols-[1fr_4.5rem_2.75rem] gap-2 sm:grid-cols-[1fr_7rem_4.5rem_2.75rem]">
            <select
              aria-label="Product"
              value={l.productId}
              onChange={(e) => choose(l, catalog.find((p) => p.id === e.target.value))}
              className={`${inputClass} col-span-full sm:col-span-1`}
            >
              <option value="">Pick a product</option>
              {catalog.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Size"
              value={l.variantId}
              disabled={!product}
              onChange={(e) => update(l.key, { variantId: e.target.value })}
              className={inputClass}
            >
              <option value="">Size</option>
              {product?.variants.map((v) => {
                const free = v.quantity + (held[v.id] ?? 0);
                return (
                  <option key={v.id} value={v.id} disabled={free < 1}>
                    {v.label} ({free})
                  </option>
                );
              })}
            </select>
            <input
              aria-label="Quantity"
              type="number"
              min={1}
              max={50}
              value={l.qty}
              onChange={(e) => update(l.key, { qty: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
              className={inputClass}
            />
            <button
              type="button"
              aria-label="Remove this product"
              disabled={lines.length === 1}
              onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
              className={btnSecondary}
            >
              ×
            </button>
          </div>
            {sizeMissing ? <p className="text-xs text-warn-soft">Size {l.size!.toUpperCase()} is not on the shelf for this product. Pick another size or product.</p> : null}
          </div>
        );
      })}
      <button
        type="button"
        className="text-sm text-gold underline underline-offset-4"
        onClick={() => onChange([...lines, emptyLine(Math.max(0, ...lines.map((l) => l.key)) + 1)])}
      >
        Add another product
      </button>
    </>
  );
}

"use client";

import { btnSecondary, inputClass } from "@/components/ui";
import { useCatalog } from "./catalog";

export type Line = { key: number; productId: string; variantId: string; qty: number };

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
  const { catalog } = useCatalog();
  const update = (key: number, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <>
      {lines.map((l) => {
        const product = catalog.find((p) => p.id === l.productId);
        return (
          <div key={l.key} className="grid grid-cols-[1fr_4.5rem_2.75rem] gap-2 sm:grid-cols-[1fr_7rem_4.5rem_2.75rem]">
            <select
              aria-label="Product"
              value={l.productId}
              onChange={(e) => update(l.key, { productId: e.target.value, variantId: "" })}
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

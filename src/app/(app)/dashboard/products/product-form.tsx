"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { createProduct, updateProduct } from "@/lib/actions/products";
import { useFormAction } from "@/lib/use-form-action";
import {
  btnPrimary,
  btnSecondary,
  inputClass,
  labelClass,
} from "@/components/ui";
import { ImageField } from "@/components/image-field";

type Category = { id: string; name: string };
type Template = {
  id: string;
  name: string;
  attributeLabel: string;
  options: string[];
};
type VariantRow = {
  key: string;
  id?: string;
  label: string;
  quantity: number;
};

type ExistingProduct = {
  id: string;
  name: string;
  categoryId: string;
  attributeLabel: string;
  variantTemplateId: string | null;
  imageUrl: string | null;
  imageKey: string | null;
  variants: { id: string; label: string; quantity: number }[];
};

function newKey() {
  return Math.random().toString(36).slice(2);
}

export function ProductForm({
  categories,
  templates,
  product,
  scheduled = false,
}: {
  categories: Category[];
  templates: Template[];
  product?: ExistingProduct;
  /** Create it on the Scheduled list instead of in stock. */
  scheduled?: boolean;
}) {
  const isEdit = !!product;
  const action = isEdit ? updateProduct : createProduct;
  const { run, pending, error } = useFormAction(action);

  const [attributeLabel, setAttributeLabel] = useState(
    product?.attributeLabel ?? "Size",
  );
  const [variants, setVariants] = useState<VariantRow[]>(
    product
      ? product.variants.map((v) => ({
          key: newKey(),
          id: v.id,
          label: v.label,
          quantity: v.quantity,
        }))
      : [{ key: newKey(), label: "", quantity: 0 }],
  );

  const serializedVariants = useMemo(
    () =>
      JSON.stringify(
        variants.map((v) => ({
          ...(v.id ? { id: v.id } : {}),
          label: v.label,
          quantity: Number(v.quantity) || 0,
        })),
      ),
    [variants],
  );

  function applyTemplate(templateId: string) {
    const t = templates.find((x) => x.id === templateId);
    if (!t) return;
    setAttributeLabel(t.attributeLabel);
    setVariants(
      t.options.map((label) => ({ key: newKey(), label, quantity: 0 })),
    );
  }

  function updateVariant(key: string, patch: Partial<VariantRow>) {
    setVariants((prev) =>
      prev.map((v) => (v.key === key ? { ...v, ...patch } : v)),
    );
  }

  function addVariant() {
    setVariants((prev) => [...prev, { key: newKey(), label: "", quantity: 0 }]);
  }

  function removeVariant(key: string) {
    setVariants((prev) => prev.filter((v) => v.key !== key));
  }

  return (
    <form action={run} className="space-y-6">
      {scheduled && <input type="hidden" name="scheduled" value="true" />}
      {isEdit ? <input type="hidden" name="id" value={product!.id} /> : null}
      <input type="hidden" name="attributeLabel" value={attributeLabel} />
      <input type="hidden" name="variants" value={serializedVariants} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Product name</label>
          <input
            name="name"
            required
            defaultValue={product?.name}
            placeholder="e.g. Classic Logo Tee"
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Category</label>
          <select
            name="categoryId"
            required
            defaultValue={product?.categoryId ?? ""}
            className={inputClass}
          >
            <option value="" disabled>
              Select a category…
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className={labelClass}>Product image</label>
        <div className="mt-2">
          <ImageField
            initialImageUrl={product?.imageUrl}
            initialImageKey={product?.imageKey}
          />
        </div>
      </div>

      <div className="rounded-xl border border-edge p-4">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-gold">Variants</h2>
            <p className="text-xs text-cream/65">
              e.g. sizes or colors, each with its own stock count.
            </p>
          </div>
          {templates.length > 0 ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-cream/60">
                Prefill from template
              </label>
              <select
                name="variantTemplateId"
                defaultValue={product?.variantTemplateId ?? ""}
                onChange={(e) => e.target.value && applyTemplate(e.target.value)}
                className={inputClass}
              >
                <option value="">— none —</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.options.join("/")})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <input
              type="hidden"
              name="variantTemplateId"
              value={product?.variantTemplateId ?? ""}
            />
          )}
        </div>

        <div className="mb-2 grid grid-cols-[1fr_7rem_2.75rem] gap-2 text-xs font-medium text-cream/60">
          <span>{attributeLabel} label</span>
          <span>Quantity</span>
          <span />
        </div>
        <div className="space-y-2">
          {variants.map((v) => (
            <div
              key={v.key}
              className="grid grid-cols-[1fr_7rem_2.75rem] items-center gap-2"
            >
              <input
                value={v.label}
                onChange={(e) => updateVariant(v.key, { label: e.target.value })}
                placeholder="e.g. M"
                className={inputClass}
              />
              <input
                type="number"
                min={0}
                value={v.quantity}
                onChange={(e) =>
                  updateVariant(v.key, {
                    quantity: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => removeVariant(v.key)}
                aria-label="Remove variant"
                className="flex h-11 w-11 items-center justify-center rounded-md border border-edge text-cream/60 transition hover:bg-raised hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 motion-reduce:transition-none"
              >
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={addVariant}
          className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-gold hover:underline sm:mt-3 sm:min-h-0"
        >
          + Add variant
        </button>
      </div>

      {error ? (
        <p className="rounded-lg border border-danger-edge/50 bg-danger-ink/40 px-3 py-2 text-sm text-danger-soft">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={btnPrimary}>
          {pending ? "Saving…" : isEdit ? "Save changes" : "Create product"}
        </button>
        <Link href="/dashboard/products" className={btnSecondary}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

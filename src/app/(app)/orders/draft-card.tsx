"use client";

import { useState, useTransition } from "react";
import { confirmOrder, setOrderStatus } from "@/lib/actions/orders";
import { useFormAction } from "@/lib/use-form-action";
import { ORDER_TYPES } from "@/lib/orders/rules";
import { Card, btnDanger, btnPrimary, btnSecondary, inputClass } from "@/components/ui";

export type CatalogProduct = {
  id: string;
  name: string;
  variants: { id: string; label: string; quantity: number }[];
};

export type Draft = {
  id: string;
  number: number;
  source: string;
  rawMessage: string | null;
  productText: string | null;
  issues: string[];
  phone: string;
  phone2: string | null;
  governorate: string;
  area: string | null;
  address: string;
  note: string | null;
  type: string;
  total: number;
  createdAt: string;
};

// What the parser's warning codes mean, in the reviewer's words.
const ISSUE_TEXT: Record<string, string> = {
  price_missing: "No price found",
  price_ambiguous: "More than one possible price",
  price_too_low: "Price looks too low",
  phone_missing: "No phone found",
  phone_invalid: "Phone looks wrong",
  province_missing: "No province found",
  area_missing: "No area found",
  product_missing: "No product found",
};

type Line = { key: number; productId: string; variantId: string; qty: number };

const small = "mb-1 block text-xs font-medium text-cream/60";

// One message waiting for review: the message as it arrived on one side, the
// fields read from it on the other. Nothing is saved and no stock moves until
// a person presses Confirm.
export function DraftCard({ draft, catalog, provinces }: { draft: Draft; catalog: CatalogProduct[]; provinces: string[] }) {
  const [lines, setLines] = useState<Line[]>([{ key: 0, productId: "", variantId: "", qty: 1 }]);
  const [nextKey, setNextKey] = useState(1);
  const { run, pending, error } = useFormAction(confirmOrder);
  const [rejecting, startReject] = useTransition();
  const [rejectError, setRejectError] = useState<string | null>(null);

  const priceUnsure = draft.issues.some((i) => i.startsWith("price_"));
  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const picked = lines.filter((l) => l.variantId);

  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-gold">
          #{draft.number} <span className="text-sm font-medium text-olive">· {draft.source === "TELEGRAM" ? "Telegram" : "Pasted"}</span>
        </h2>
        <p className="text-xs text-olive">{draft.createdAt}</p>
      </div>

      {draft.issues.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Check before confirming">
          {draft.issues.map((i) => (
            <li key={i} className="rounded-full border border-warn-edge bg-warn-ink/60 px-3 py-1 text-xs font-medium text-warn-soft">
              {ISSUE_TEXT[i] ?? i}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <div>
          <p className={small}>Message as it arrived</p>
          {/* Each line gets its own direction: a phone number on its own line must
              read left to right even though the lines around it are Arabic. */}
          <div className="max-h-72 overflow-auto rounded-lg border border-edge bg-raised p-3 text-sm leading-relaxed text-cream">
            {(draft.rawMessage || "(no message)").split("\n").map((line, i) => (
              <p key={i} dir="auto" className="min-h-[1.5em] whitespace-pre-wrap break-words">
                {line}
              </p>
            ))}
          </div>
        </div>

        <form action={run} className="space-y-3">
          <input type="hidden" name="id" value={draft.id} />
          <input type="hidden" name="items" value={JSON.stringify(picked.map((l) => ({ variantId: l.variantId, qty: l.qty })))} />

          <fieldset className="space-y-2">
            <legend className={small}>
              Product and size from stock{draft.productText ? <> · message says: <bdi dir="auto" className="text-cream">{draft.productText}</bdi></> : null}
            </legend>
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
                    {product?.variants.map((v) => (
                      <option key={v.id} value={v.id} disabled={v.quantity < 1}>
                        {v.label} ({v.quantity})
                      </option>
                    ))}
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
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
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
              onClick={() => {
                setLines((ls) => [...ls, { key: nextKey, productId: "", variantId: "", qty: 1 }]);
                setNextKey((k) => k + 1);
              }}
            >
              Add another product
            </button>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={small} htmlFor={`price-${draft.id}`}>
                Price to collect (IQD)
              </label>
              <input
                id={`price-${draft.id}`}
                name="price"
                inputMode="numeric"
                required
                // An unsure price is left for the person to type, never pre-filled.
                defaultValue={priceUnsure || draft.total <= 0 ? "" : draft.total}
                placeholder={priceUnsure && draft.total > 0 ? `maybe ${draft.total}` : "Type the price"}
                className={inputClass}
              />
            </div>
            <div>
              <label className={small} htmlFor={`type-${draft.id}`}>
                Type
              </label>
              <select id={`type-${draft.id}`} name="type" defaultValue={draft.type} className={inputClass}>
                {ORDER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={small} htmlFor={`phone-${draft.id}`}>
                Phone
              </label>
              <input id={`phone-${draft.id}`} name="phone" inputMode="tel" dir="ltr" required defaultValue={draft.phone} className={inputClass} />
            </div>
            <div>
              <label className={small} htmlFor={`phone2-${draft.id}`}>
                Second phone
              </label>
              <input id={`phone2-${draft.id}`} name="phone2" inputMode="tel" dir="ltr" defaultValue={draft.phone2 ?? ""} className={inputClass} />
            </div>
            <div>
              <label className={small} htmlFor={`gov-${draft.id}`}>
                Province
              </label>
              <input id={`gov-${draft.id}`} name="governorate" dir="auto" required list="province-list" defaultValue={draft.governorate} className={inputClass} />
            </div>
            <div>
              <label className={small} htmlFor={`area-${draft.id}`}>
                Area
              </label>
              <input id={`area-${draft.id}`} name="area" dir="auto" defaultValue={draft.area ?? ""} className={inputClass} />
            </div>
            <div className="sm:col-span-2">
              <label className={small} htmlFor={`addr-${draft.id}`}>
                Address (the area is used when empty)
              </label>
              <input id={`addr-${draft.id}`} name="address" dir="auto" defaultValue={draft.address} className={inputClass} />
            </div>
            <div className="sm:col-span-2">
              <label className={small} htmlFor={`note-${draft.id}`}>
                Note for delivery
              </label>
              <input id={`note-${draft.id}`} name="note" dir="auto" defaultValue={draft.note ?? ""} className={inputClass} />
            </div>
          </div>

          <datalist id="province-list">
            {provinces.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>

          <p role="alert" className="text-sm text-warn empty:hidden">
            {error ?? rejectError}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={rejecting || pending}
              className={btnDanger}
              onClick={() => {
                if (!window.confirm("Remove this message from the list? It is not an order.")) return;
                setRejectError(null);
                startReject(async () => {
                  const res = await setOrderStatus(draft.id, "CANCELLED");
                  if (res.error) setRejectError(res.error);
                });
              }}
            >
              Not an order
            </button>
            <button type="submit" disabled={pending || picked.length === 0} className={btnPrimary}>
              {pending ? "Confirming" : "Confirm and take from stock"}
            </button>
          </div>
        </form>
      </div>
    </Card>
  );
}

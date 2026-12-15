"use client";

import { useMemo, useState, useTransition } from "react";
import { confirmOrder, setOrderStatus } from "@/lib/actions/orders";
import { useFormAction } from "@/lib/use-form-action";
import { ORDER_TYPES } from "@/lib/orders/rules";
import { Card, btnDanger, btnPrimary, inputClass } from "@/components/ui";
import { ItemPicker, emptyLine, pickedItems, type Line } from "./item-picker";
import { useCatalog } from "./catalog";
import { closestProducts } from "@/lib/orders/suggest";

export type Draft = {
  id: string;
  number: number;
  source: string;
  sender?: string | null;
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
  /** Other live orders with the same phone from the last few days. */
  twins?: { number: number; samePrice: boolean; confirmed: boolean }[];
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

const small = "mb-1 block text-xs font-medium text-cream/60";

// One message waiting for review: the message as it arrived on one side, the
// fields read from it on the other. Nothing is saved and no stock moves until
// a person presses Confirm.
export function DraftCard({ draft }: { draft: Draft }) {
  const [lines, setLines] = useState<Line[]>([emptyLine(0)]);
  const { run, pending, error } = useFormAction(confirmOrder);
  const [rejecting, startReject] = useTransition();
  const [rejectError, setRejectError] = useState<string | null>(null);

  const priceUnsure = draft.issues.some((i) => i.startsWith("price_"));
  const picked = pickedItems(lines);
  const { catalog } = useCatalog();
  const closest = useMemo(() => closestProducts(draft.productText, catalog), [draft.productText, catalog]);
  // A suggestion fills the first empty row; the size is still chosen by hand.
  const pickSuggestion = (productId: string) => {
    const free = lines.find((l) => !l.productId);
    setLines(
      free
        ? lines.map((l) => (l.key === free.key ? { ...l, productId, variantId: "" } : l))
        : [...lines, { ...emptyLine(Math.max(0, ...lines.map((l) => l.key)) + 1), productId }],
    );
  };

  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-gold">
          #{draft.number} <span className="text-sm font-medium text-olive">· {draft.source === "TELEGRAM" ? "Telegram" : "Pasted"}{draft.sender ? <> · <bdi dir="auto">{draft.sender}</bdi></> : null}</span>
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

      {draft.twins && draft.twins.length > 0 ? (
        <p role="note" className="mt-3 rounded-lg border border-warn-edge bg-warn-ink/60 px-3 py-2 text-sm text-warn-soft">
          <strong>Possibly the same order twice.</strong> Same phone as{" "}
          {draft.twins.map((t, i) => (
            <span key={t.number}>
              {i > 0 ? ", " : ""}#{t.number} ({t.confirmed ? "already confirmed" : "waiting"}
              {t.samePrice ? ", same price" : ""})
            </span>
          ))}
          . Confirm only one, and press “Not an order” on the copy.
        </p>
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

        <form
      // Sent by hand, not as a form action: a form action clears every field
      // when it returns, which would wipe the person's typing on a refused save.
      onSubmit={(e) => {
        e.preventDefault();
        run(new FormData(e.currentTarget));
      }}
      className="space-y-3"
    >
          <input type="hidden" name="id" value={draft.id} />
          <input type="hidden" name="items" value={JSON.stringify(picked)} />

          <fieldset className="space-y-2">
            <legend className={small}>
              Product and size from stock{draft.productText ? <> · message says: <bdi dir="auto" className="text-cream">{draft.productText}</bdi></> : null}
            </legend>
            {closest.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-olive">Closest names:</span>
                {closest.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    dir="auto"
                    aria-pressed={lines.some((l) => l.productId === p.id)}
                    onClick={() => pickSuggestion(p.id)}
                    className="rounded-full border border-edge px-3 py-1 text-xs text-cream hover:border-gold aria-pressed:border-gold aria-pressed:text-gold"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            ) : null}
            <ItemPicker lines={lines} onChange={setLines} />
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

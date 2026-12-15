"use client";

import { useState } from "react";
import { saveOrderEdit } from "@/lib/actions/orders";
import { useFormAction } from "@/lib/use-form-action";
import { ORDER_TYPES } from "@/lib/orders/rules";
import { btnPrimary, btnSecondary, inputClass } from "@/components/ui";
import { ItemPicker, emptyLine, pickedItems, type Line } from "./item-picker";

export type EditableOrder = {
  id: string;
  number: number;
  customerName: string;
  phone: string;
  phone2: string | null;
  governorate: string;
  area: string | null;
  address: string;
  note: string | null;
  type: string;
  total: number;
  /** When it went out in a delivery file, already formatted; null if it has not. */
  exported: string | null;
  items: { productId: string | null; variantId: string | null; qty: number }[];
};

const small = "mb-1 block text-xs font-medium text-cream/60";

// Change a confirmed order in place. Closed until someone presses Edit, so a
// day's list stays short. Saving re-runs every check on the server.
export function OrderEdit({ order }: { order: EditableOrder }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 border-t border-edge pt-3">
      {open ? (
        <EditForm order={order} close={() => setOpen(false)} />
      ) : (
        <button type="button" className={btnSecondary} onClick={() => setOpen(true)}>
          Edit this order
        </button>
      )}
    </div>
  );
}

function EditForm({ order, close }: { order: EditableOrder; close: () => void }) {
  const start: Line[] = order.items.flatMap((i, n) =>
    i.variantId && i.productId ? [{ key: n, productId: i.productId, variantId: i.variantId, qty: i.qty }] : [],
  );
  const [lines, setLines] = useState<Line[]>(start.length ? start : [emptyLine(0)]);
  const { run, pending, error } = useFormAction(saveOrderEdit, close);
  const held: Record<string, number> = {};
  for (const l of start) held[l.variantId] = (held[l.variantId] ?? 0) + l.qty;
  const id = order.id;

  return (
    <form
      // Sent by hand, not as a form action: a form action clears every field
      // when it returns, which would wipe the person's typing on a refused save.
      onSubmit={(e) => {
        e.preventDefault();
        run(new FormData(e.currentTarget));
      }}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="items" value={JSON.stringify(pickedItems(lines))} />

      {order.exported ? (
        <p role="note" className="rounded-lg border border-warn-edge bg-warn-ink/60 px-3 py-2 text-sm text-warn-soft">
          This order already went to the delivery company on {order.exported}. They still have the old details: after saving, tell them
          what changed.
        </p>
      ) : null}

      <fieldset className="space-y-2">
        <legend className={small}>Products and sizes (stock follows what you change)</legend>
        <ItemPicker lines={lines} onChange={setLines} held={held} />
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={small} htmlFor={`e-name-${id}`}>
            Customer name
          </label>
          <input
            id={`e-name-${id}`}
            name="customerName"
            dir="auto"
            defaultValue={order.customerName === "A" ? "" : order.customerName}
            className={inputClass}
          />
        </div>
        <div>
          <label className={small} htmlFor={`e-price-${id}`}>
            Price to collect (IQD)
          </label>
          <input id={`e-price-${id}`} name="price" inputMode="numeric" required defaultValue={order.total} className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`e-phone-${id}`}>
            Phone
          </label>
          <input id={`e-phone-${id}`} name="phone" inputMode="tel" dir="ltr" required defaultValue={order.phone} className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`e-phone2-${id}`}>
            Second phone
          </label>
          <input id={`e-phone2-${id}`} name="phone2" inputMode="tel" dir="ltr" defaultValue={order.phone2 ?? ""} className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`e-gov-${id}`}>
            Province
          </label>
          <input id={`e-gov-${id}`} name="governorate" dir="auto" required list="province-list" defaultValue={order.governorate} className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`e-area-${id}`}>
            Area
          </label>
          <input id={`e-area-${id}`} name="area" dir="auto" defaultValue={order.area ?? ""} className={inputClass} />
        </div>
        <div className="sm:col-span-2">
          <label className={small} htmlFor={`e-addr-${id}`}>
            Address (the area is used when empty)
          </label>
          <input id={`e-addr-${id}`} name="address" dir="auto" defaultValue={order.address} className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`e-note-${id}`}>
            Note for delivery
          </label>
          <input id={`e-note-${id}`} name="note" dir="auto" defaultValue={order.note ?? ""} className={inputClass} />
        </div>
        <div>
          <label className={small} htmlFor={`e-type-${id}`}>
            Type
          </label>
          <select id={`e-type-${id}`} name="type" defaultValue={order.type} className={inputClass}>
            {ORDER_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p role="alert" className="text-sm text-warn empty:hidden">
        {error}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <button type="button" className={btnSecondary} disabled={pending} onClick={close}>
          Close without saving
        </button>
        <button type="submit" className={btnPrimary} disabled={pending}>
          {pending ? "Saving" : `Save changes to #${order.number}`}
        </button>
      </div>
    </form>
  );
}

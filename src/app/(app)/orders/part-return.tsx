"use client";

import { useState } from "react";
import { returnPartOfOrder } from "@/lib/actions/orders";
import { useFormAction } from "@/lib/use-form-action";
import { btnSecondary, inputClass } from "@/components/ui";

type Item = { id: string; name: string; qty: number };

// Some pieces came back and the customer kept the rest. The pieces entered
// here go back on the shelf and off the order; the order stays open.
export function PartReturn({ id, items, total }: { id: string; items: Item[]; total: number }) {
  const [open, setOpen] = useState(false);
  const { run, pending, error } = useFormAction(returnPartOfOrder, () => setOpen(false));

  if (!open) {
    return (
      <button type="button" className={`${btnSecondary} mt-3`} onClick={() => setOpen(true)}>
        Return part of this order
      </button>
    );
  }
  return (
    <form action={run} className="mt-3 space-y-3 rounded-lg border border-edge bg-ink/40 p-3">
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-cream">
        <strong>Which pieces came back?</strong> They return to stock. The rest stays on the order.
      </p>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="grid grid-cols-[1fr_5rem] items-center gap-2 text-sm">
            <label htmlFor={`back-${i.id}`} dir="auto" className="min-w-0 break-words text-cream/85">
              {i.name} <span className="text-cream/60">· has {i.qty}</span>
            </label>
            <input id={`back-${i.id}`} name={`back:${i.id}`} type="number" inputMode="numeric" min={0} max={i.qty} defaultValue={0} className={inputClass} />
          </li>
        ))}
      </ul>
      <div>
        <label htmlFor={`nt-${id}`} className="mb-1 block text-xs font-medium text-cream/60">
          Amount collected for what was kept (IQD). Leave empty to keep {total.toLocaleString("en-US")}.
        </label>
        <input id={`nt-${id}`} name="newTotal" inputMode="numeric" autoComplete="off" className={`${inputClass} sm:w-56`} />
      </div>
      {error ? <p role="alert" className="text-sm text-warn">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={btnSecondary}>
          {pending ? "Working…" : "Put these back in stock"}
        </button>
        <button type="button" disabled={pending} className="min-h-10 px-3 text-sm text-cream/70 hover:text-cream" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

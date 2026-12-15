"use client";

import { useRef } from "react";
import { addPastedOrder } from "@/lib/actions/orders";
import { useFormAction } from "@/lib/use-form-action";
import { btnPrimary, inputClass } from "@/components/ui";

// For an order that did not come through the Telegram channel: paste the
// message and it joins the same review queue.
export function PasteForm() {
  const ref = useRef<HTMLFormElement>(null);
  const { run, pending, error } = useFormAction(addPastedOrder, () => ref.current?.reset());
  return (
    <form ref={ref} action={run} className="space-y-3">
      <label htmlFor="paste" className="block text-sm font-medium text-cream/80">
        Paste an order message
      </label>
      <textarea
        id="paste"
        name="message"
        rows={4}
        dir="auto"
        required
        placeholder="الصق رسالة الطلب هنا"
        className={inputClass}
      />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={btnPrimary}>
          {pending ? "Reading" : "Read message"}
        </button>
        {error ? <p className="text-sm text-warn">{error}</p> : null}
      </div>
    </form>
  );
}

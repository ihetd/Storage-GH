"use client";

import { useState, useTransition } from "react";
import { sendOrderAgain } from "@/lib/actions/orders";
import { btnPrimary } from "@/components/ui";

// Shown on an order that was edited after it went to the delivery company.
// Sending again is a person's decision: the company still holds the old copy.
export function SendAgain({ id, number }: { id: string; number: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-2">
      <button
        type="button"
        disabled={pending}
        className={btnPrimary}
        onClick={() => {
          if (
            !window.confirm(
              `Put #${number} in the next delivery file again?\n\nThe delivery company still has the old copy. Remove or cancel the old one with them, or the customer gets two parcels.`,
            )
          )
            return;
          setError(null);
          start(async () => {
            const res = await sendOrderAgain(id);
            if (res.error) setError(res.error);
          });
        }}
      >
        {pending ? "Working…" : "Send again in the next file"}
      </button>
      {error ? <p className="mt-1 text-sm text-warn">{error}</p> : null}
    </div>
  );
}

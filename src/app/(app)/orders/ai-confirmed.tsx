"use client";

import { useState, useTransition } from "react";
import { ackAiConfirm } from "@/lib/actions/orders";
import { btnSecondary } from "@/components/ui";

// Shown on an order the AI confirmed by itself. The stock is already taken;
// a person compares it with the message, then either says it is right or
// edits the order below (which also clears this note).
export function AiConfirmed({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div role="note" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-gold/50 bg-raised px-3 py-2 text-sm text-cream">
      <p className="min-w-0 flex-1">
        <strong className="text-gold">Confirmed by AI.</strong> Compare the products and sizes with the message. Use Edit if something is wrong.
      </p>
      <button
        type="button"
        disabled={pending}
        className={btnSecondary}
        onClick={() => {
          setError(null);
          start(async () => {
            const res = await ackAiConfirm(id);
            if (res.error) setError(res.error);
          });
        }}
      >
        {pending ? "Working…" : "Checked, it is right"}
      </button>
      {error ? <p className="w-full text-warn">{error}</p> : null}
    </div>
  );
}

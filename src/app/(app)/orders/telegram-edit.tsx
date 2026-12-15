"use client";

import { useState, useTransition } from "react";
import { ackTelegramEdit } from "@/lib/actions/orders";
import { btnSecondary } from "@/components/ui";

// Shown when the channel message of a confirmed order was edited afterwards.
// The order itself was not touched: a person compares and decides.
export function TelegramEdited({ id, before, now }: { id: string; before: string; now: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div role="note" className="mt-2 rounded-lg border border-warn-edge bg-warn-ink/60 px-3 py-2 text-sm text-warn-soft">
      <p>
        <strong>The Telegram message was edited after this order was confirmed.</strong> The order was not changed. Compare, then
        edit the order below if it needs it.
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {[
          ["Before", before],
          ["Now", now],
        ].map(([label, text]) => (
          <div key={label}>
            <p className="text-xs text-cream/60">{label}</p>
            <div className="max-h-48 overflow-auto rounded-lg border border-edge bg-raised p-2 text-cream">
              {text.split("\n").map((line, i) => (
                <p key={i} dir="auto" className="min-h-[1.5em] whitespace-pre-wrap break-words">
                  {line}
                </p>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={pending}
        className={`${btnSecondary} mt-2`}
        onClick={() => {
          setError(null);
          start(async () => {
            const res = await ackTelegramEdit(id);
            if (res.error) setError(res.error);
          });
        }}
      >
        {pending ? "Working…" : "Checked, the order is right"}
      </button>
      {error ? <p className="mt-1 text-warn">{error}</p> : null}
    </div>
  );
}

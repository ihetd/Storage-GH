"use client";

import { useState, useTransition } from "react";
import { clsx } from "clsx";
import type { ActionResult } from "@/lib/actions/types";

// Generic delete control. Pass a server action already bound to the target id
// (e.g. deleteCategory.bind(null, id)). Shows a confirm step and surfaces any
// error the action returns.
export function DeleteButton({
  action,
  confirmLabel = "Delete this item?",
  className,
}: {
  action: () => Promise<ActionResult>;
  confirmLabel?: string;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (res?.error) {
        setError(res.error);
        setConfirming(false);
      }
    });
  }

  if (confirming) {
    return (
      <span className="inline-flex flex-wrap items-center justify-end gap-2">
        <span className="w-full text-right text-xs text-cream/60 sm:w-auto">{confirmLabel}</span>
        <button
          type="button"
          onClick={run}
          disabled={pending}
          className="min-h-10 rounded-md bg-danger-strong px-3 py-1 text-sm sm:min-h-0 sm:text-xs font-semibold text-white hover:bg-danger-mid disabled:opacity-60"
        >
          {pending ? "…" : "Yes"}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          disabled={pending}
          className="min-h-10 rounded-md border border-edge px-3 py-1 text-sm sm:min-h-0 sm:text-xs font-medium text-cream/70 hover:bg-raised"
        >
          No
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2">
      {error ? (
        <span className="text-xs text-danger">{error}</span>
      ) : null}
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={clsx(
          "min-h-10 rounded-md px-3 py-1 text-sm font-medium text-danger hover:bg-danger-ink/40 sm:min-h-0 sm:text-xs",
          className,
        )}
      >
        Delete
      </button>
    </span>
  );
}

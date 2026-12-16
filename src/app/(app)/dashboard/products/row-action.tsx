"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/actions/types";

/** A one-press row action that can be undone (archive, restore), so it asks nothing. */
export function RowAction({ action, label }: { action: () => Promise<ActionResult>; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      {error ? <span role="alert" className="text-xs text-warn-soft">{error}</span> : null}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await action();
            setError(res?.error ?? null);
          })
        }
        className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium text-cream/70 hover:text-gold hover:underline disabled:opacity-60 sm:min-h-0 sm:px-0 sm:text-xs"
      >
        {pending ? "…" : label}
      </button>
    </span>
  );
}

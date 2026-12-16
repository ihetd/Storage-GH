"use client";

import { useState, useTransition } from "react";
import { setOrderStatus } from "@/lib/actions/orders";
import { inputClass } from "@/components/ui";

const LABELS: Record<string, string> = {
  NEW: "New (from the store)",
  CONFIRMED: "Confirmed",
  SHIPPED: "With delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled (stock back)",
  RETURNED: "Returned (stock back)",
};

export function OrderStatus({ id, status, locked }: { id: string; status: string; locked: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <label className="sr-only" htmlFor={`st-${id}`}>
        Status
      </label>
      <select
        id={`st-${id}`}
        value={status}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          if (
            (next === "CANCELLED" || next === "RETURNED") &&
            !locked &&
            !window.confirm("This puts the order's pieces back in stock and cannot be undone. Continue?")
          )
            return;
          setError(null);
          start(async () => {
            const res = await setOrderStatus(id, next);
            if (res.error) setError(res.error);
          });
        }}
        className={`${inputClass} font-medium sm:w-56`}
      >
        {Object.entries(LABELS).map(([value, text]) => (
          <option key={value} value={value} disabled={locked && value !== "CANCELLED" && value !== "RETURNED"}>
            {text}
          </option>
        ))}
      </select>
      {error ? <p className="mt-1 text-sm text-warn">{error}</p> : null}
    </div>
  );
}

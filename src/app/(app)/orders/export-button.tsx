"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { btnPrimary, inputClass } from "@/components/ui";

// Downloads the delivery company's file for confirmed orders that have not
// gone out yet. The server leaves out any order with a problem and says so.
export function ExportButton({
  waiting,
  last,
  companies,
}: {
  waiting: number;
  last: { at: string; label: string; count: number } | null;
  companies: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [company, setCompany] = useState(companies[0].id);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function run(again?: string) {
    setBusy(true);
    setNote(null);
    try {
      const query = new URLSearchParams({ format: company, ...(again ? { again } : {}) });
      const res = await fetch(`/api/orders/export?${query}`, { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setNote(body?.error ?? "The export failed. Try again.");
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "orders";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      const included = res.headers.get("x-orders-included");
      const skipped = Number(res.headers.get("x-orders-skipped") ?? 0);
      const numbers = (res.headers.get("x-orders-skipped-numbers") ?? "").split(",").filter(Boolean).map((n) => `#${n}`).join(", ");
      setNote(
        skipped > 0
          ? `${included} exported. ${skipped} left out (${numbers}): price, phone, address or province is missing or unknown to the delivery company.`
          : `${included} exported.`,
      );
      router.refresh();
    } catch {
      setNote("The export failed. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-row-reverse flex-wrap items-center gap-x-3 gap-y-1">
      <div className="flex items-center gap-2">
        {companies.length > 1 ? (
          <>
            <label htmlFor="company" className="sr-only">
              Delivery company
            </label>
            <select id="company" value={company} onChange={(e) => setCompany(e.target.value)} className={`${inputClass} w-auto`}>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </>
        ) : null}
        <button type="button" onClick={() => run()} disabled={busy || waiting === 0} className={btnPrimary}>
          {busy ? "Exporting" : `Export for ${companies.find((c) => c.id === company)?.name ?? "delivery"} (${waiting})`}
        </button>
      </div>
      {last ? (
        <button type="button" disabled={busy} onClick={() => run(last.at)} title={`Download the last file again, ${last.label}`} className="inline-flex min-h-11 items-center text-xs text-olive underline underline-offset-4 sm:min-h-0">
          Last file ({last.count})
        </button>
      ) : null}
      </div>
      <p aria-live="polite" className="text-xs text-olive empty:hidden">
        {note}
      </p>
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { clsx } from "clsx";
import { useTransition } from "react";
import { deleteMoneyEntry, repayPartner, saveMoneyEntry, saveOpeningBalance } from "@/lib/actions/money";
import { useFormAction } from "@/lib/use-form-action";
import { DeleteButton } from "@/components/delete-button";
import { btnPrimary, btnSecondary, inputClass } from "@/components/ui";
import { COMMISSION_NAME, PARTNERS, digitsOnly, formatIQD } from "@/lib/money";

type Entry = {
  id: string;
  direction: "IN" | "OUT";
  amount: number;
  category: string;
  note: string | null;
  date: string;
  paidBy?: string | null;
  repaid?: boolean;
};

/** Keeps the thousands commas visible while typing (1250000 -> 1,250,000). */
function withCommas(raw: string): string {
  const digits = digitsOnly(raw);
  return digits ? Number(digits).toLocaleString("en-US") : "";
}

export function EntryForm({
  direction,
  categories,
  today,
  entry,
  onDone,
}: {
  direction: "IN" | "OUT";
  categories: string[];
  today: string;
  entry?: Entry;
  onDone?: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [amount, setAmount] = useState(entry ? formatIQD(entry.amount) : "");
  const [category, setCategory] = useState(entry?.category ?? "");
  const [paidBy, setPaidBy] = useState(entry?.paidBy ?? "");
  const { run, pending, error } = useFormAction(saveMoneyEntry, () => {
    if (entry) return onDone?.();
    formRef.current?.reset();
    setAmount("");
    setCategory("");
    setPaidBy("");
    onDone?.();
  });

  return (
    <form ref={formRef} action={run} className="space-y-3">
      <input type="hidden" name="direction" value={direction} />
      {entry ? <input type="hidden" name="id" value={entry.id} /> : null}
      <div>
        <label className="mb-1 block text-xs font-medium text-cream/60">Amount (د.ع)</label>
        <input
          name="amount"
          inputMode="numeric"
          required
          value={amount}
          onChange={(e) => setAmount(withCommas(e.target.value))}
          placeholder="0"
          className={clsx(inputClass, "text-lg tabular-nums")}
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-cream/60">Category</label>
        <input
          name="category"
          required
          dir="auto"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Pick or type"
          className={inputClass}
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              dir="auto"
              onClick={() => setCategory(c)}
              aria-pressed={category === c}
              className={clsx(
                "min-h-10 rounded-full px-3.5 text-sm transition",
                category === c
                  ? "bg-gold/20 text-gold ring-1 ring-gold/50"
                  : "bg-surface text-cream/70 ring-1 ring-edge hover:text-cream",
              )}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      {direction === "OUT" ? (
        <div>
          <label className="mb-1 block text-xs font-medium text-cream/60">منو دفع؟</label>
          <input type="hidden" name="paidBy" value={paidBy} />
          <div className="flex flex-wrap gap-1.5">
            {[["", "البيج"], ...PARTNERS.map((p) => [p, p])].map(([value, label]) => (
              <button
                key={label}
                type="button"
                dir="auto"
                onClick={() => setPaidBy(value)}
                aria-pressed={paidBy === value}
                className={clsx(
                  "min-h-10 rounded-full px-3.5 text-sm transition",
                  paidBy === value
                    ? "bg-gold/20 text-gold ring-1 ring-gold/50"
                    : "bg-surface text-cream/70 ring-1 ring-edge hover:text-cream",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {paidBy ? (
            <p className="mt-1 text-xs text-cream/55">
              Not taken from the cash until you mark {paidBy} as paid back.
            </p>
          ) : null}
        </div>
      ) : null}
      <div>
        <label className="mb-1 block text-xs font-medium text-cream/60">Date</label>
        <input name="date" type="date" required defaultValue={entry?.date ?? today} className={inputClass} />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-cream/60">Note</label>
        <textarea
          name="note"
          dir="auto"
          rows={2}
          maxLength={300}
          defaultValue={entry?.note ?? ""}
          className={clsx(inputClass, "min-h-16 resize-y [field-sizing:content]")}
        />
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={btnPrimary}>
          {entry ? "Save" : direction === "IN" ? "Add money in" : "Add money out"}
        </button>
        {entry ? (
          <button type="button" onClick={onDone} className={btnSecondary}>
            Cancel
          </button>
        ) : null}
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </form>
  );
}

export function EntryRow({
  entry,
  categories,
  today,
}: {
  entry: Entry;
  categories: string[];
  today: string;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="px-4 py-3">
        <EntryForm
          direction={entry.direction}
          categories={categories}
          today={today}
          entry={entry}
          onDone={() => setEditing(false)}
        />
      </li>
    );
  }
  const sign = entry.direction === "IN" ? "+" : "−";
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <button type="button" onClick={() => setEditing(true)} className="min-h-11 min-w-0 flex-1 text-left">
        <div dir="auto" className="break-words text-sm text-cream">{entry.category}</div>
        {entry.note ? <div dir="auto" className="whitespace-pre-wrap break-words text-xs text-cream/60">{entry.note}</div> : null}
        {entry.paidBy ? (
          <div dir="auto" className="text-xs text-gold/80">
            {entry.paidBy === COMMISSION_NAME ? `${entry.paidBy} يطلب` : `دفع ${entry.paidBy}`}{entry.repaid ? " · تم التسديد" : " · لم يُسدَّد"}
          </div>
        ) : null}
      </button>
      <span className={clsx("shrink-0 font-semibold tabular-nums", entry.direction === "IN" ? "text-ok" : "text-danger")}>
        {sign}
        {formatIQD(entry.amount)}
      </span>
      <DeleteButton action={deleteMoneyEntry.bind(null, entry.id)} confirmLabel="Delete this entry?" />
    </li>
  );
}

export function OpeningBalanceForm({
  openingBalance,
  openingDate,
}: {
  openingBalance: number;
  openingDate: string;
}) {
  const [amount, setAmount] = useState(formatIQD(openingBalance));
  const [saved, setSaved] = useState(false);
  const { run, pending, error } = useFormAction(saveOpeningBalance, () => setSaved(true));
  return (
    <form action={run} className="flex flex-wrap items-end gap-3">
      <div className="min-w-40 flex-1">
        <label className="mb-1 block text-xs font-medium text-cream/60">Cash counted (د.ع)</label>
        <input
          name="openingBalance"
          inputMode="numeric"
          value={amount}
          onChange={(e) => { setAmount(withCommas(e.target.value)); setSaved(false); }}
          className={clsx(inputClass, "tabular-nums")}
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-cream/60">On date</label>
        <input name="openingDate" type="date" defaultValue={openingDate} className={inputClass} />
      </div>
      <button type="submit" disabled={pending} className={btnSecondary}>
        {saved ? "Saved" : "Save"}
      </button>
      <p className="w-full text-xs text-cream/55">
        Entries before this date stay in the lists but don&apos;t change the balance.
      </p>
      {error ? <p className="w-full text-sm text-danger">{error}</p> : null}
    </form>
  );
}

// «تسديد» opens two choices: pay back everything left, or type the amount
// the shop gave him now.
export function RepayButton({ id, left }: { id: string; left: number }) {
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"closed" | "choose" | "part">("closed");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);

  function run(value?: string) {
    setError(null);
    start(async () => {
      const res = await repayPartner(id, value);
      if (res?.error) setError(res.error);
      else { setMode("closed"); setAmount(""); }
    });
  }

  const chip = "min-h-10 rounded-md px-3 text-sm font-medium disabled:opacity-50";

  if (mode === "closed") {
    return (
      <button type="button" onClick={() => setMode("choose")} className={clsx(chip, "shrink-0 text-ok ring-1 ring-ok/40 hover:bg-ok/10")}>
        تسديد
      </button>
    );
  }

  return (
    <div dir="rtl" className="flex w-full flex-wrap items-center gap-2 rounded-lg bg-ink/60 p-2">
      {mode === "choose" ? (
        <>
          <button type="button" disabled={pending} onClick={() => run()} className={clsx(chip, "bg-ok/15 text-ok ring-1 ring-ok/40")}>
            تم التسديد ({formatIQD(left)})
          </button>
          <button type="button" onClick={() => setMode("part")} className={clsx(chip, "text-cream ring-1 ring-edge")}>
            تحديد المبلغ
          </button>
        </>
      ) : (
        <form
          onSubmit={(e) => { e.preventDefault(); run(amount); }}
          className="flex flex-1 items-center gap-2"
        >
          <input
            autoFocus
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(withCommas(e.target.value))}
            placeholder={`المبلغ (الباقي ${formatIQD(left)})`}
            aria-label="Amount paid back"
            className={clsx(inputClass, "h-9 min-w-0 flex-1 tabular-nums")}
          />
          <button type="submit" disabled={pending || !amount} className={clsx(chip, "bg-ok/15 text-ok ring-1 ring-ok/40")}>
            تسديد
          </button>
        </form>
      )}
      <button type="button" onClick={() => { setMode("closed"); setError(null); }} className={clsx(chip, "text-cream/60")}>
        إلغاء
      </button>
      {error ? <p className="w-full text-xs text-danger">{error}</p> : null}
    </div>
  );
}

// Two big buttons; tapping one opens just that form, so the page stays short.
export function QuickAdd({
  inChoices,
  outChoices,
  today,
}: {
  inChoices: string[];
  outChoices: string[];
  today: string;
}) {
  const [open, setOpen] = useState<"IN" | "OUT" | null>(null);
  const big = "flex min-h-14 flex-1 items-center justify-center gap-2 rounded-xl text-base font-semibold ring-1 transition";
  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        <button
          type="button"
          aria-expanded={open === "IN"}
          onClick={() => setOpen(open === "IN" ? null : "IN")}
          className={clsx(big, open === "IN" ? "bg-ok/15 text-ok ring-ok/50" : "bg-surface text-ok ring-edge")}
        >
          + Money in
        </button>
        <button
          type="button"
          aria-expanded={open === "OUT"}
          onClick={() => setOpen(open === "OUT" ? null : "OUT")}
          className={clsx(big, open === "OUT" ? "bg-danger-ink/40 text-danger ring-danger-edge" : "bg-surface text-danger ring-edge")}
        >
          − Money out
        </button>
      </div>
      {open ? (
        <div className="rounded-xl border border-edge bg-surface p-4">
          <EntryForm
            key={open}
            direction={open}
            categories={open === "IN" ? inChoices : outChoices}
            today={today}
            onDone={() => setOpen(null)}
          />
        </div>
      ) : null}
    </div>
  );
}

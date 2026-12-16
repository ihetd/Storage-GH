"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";

// The day's title doubles as the date picker: tapping it opens the calendar
// and choosing a date goes straight there, so no separate field or Go button.
export function DayJump({ day, today, show, title, short }: { day: string; today: string; show: string; title: string; short: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);

  return (
    <span className="relative inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-base font-bold text-cream hover:bg-raised">
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{title}</span>
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 text-cream/60" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="m5 7.5 5 5 5-5" />
      </svg>
      <input
        ref={input}
        type="date"
        aria-label="Go to a day"
        defaultValue={day}
        max={today}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        onClick={() => {
          try {
            input.current?.showPicker();
          } catch {
            // Older browsers open their own picker on tap.
          }
        }}
        onChange={(e) => {
          const next = e.target.value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || next > today || next === day) return;
          const q = new URLSearchParams();
          if (next !== today) q.set("day", next);
          if (show !== "all") q.set("show", show);
          const text = q.toString();
          router.push(text ? `/orders?${text}` : "/orders");
        }}
      />
    </span>
  );
}

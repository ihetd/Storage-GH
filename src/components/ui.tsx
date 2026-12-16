import { clsx } from "clsx";

// Shared Tailwind class strings so forms/tables look consistent across the
// dashboard without repeating long className lists.

export const inputClass =
  "w-full min-h-11 rounded-lg border border-edge bg-raised px-3 py-2 text-base text-cream sm:min-h-0 sm:text-sm placeholder:text-cream/55 outline-none transition focus-visible:border-gold/60 focus-visible:ring-2 focus-visible:ring-gold/20 motion-reduce:transition-none";

export const labelClass = "block text-sm font-medium text-cream/80";

export const btnPrimary =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-maroon px-3.5 py-2 sm:min-h-0 text-sm font-semibold text-cream transition hover:bg-maroon-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60";

export const btnSecondary =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-edge bg-surface px-3 py-1.5 sm:min-h-0 text-sm font-medium text-cream/90 transition hover:border-gold/40 hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60";

export const btnDanger =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-danger-edge/60 sm:min-h-0 bg-surface px-3 py-1.5 text-sm font-medium text-danger transition hover:bg-danger-ink/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-mid/40 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60";

export function Card({
  children,
  className,
  hidden,
}: {
  children: React.ReactNode;
  className?: string;
  /** Hide without unmounting, so any form fields inside still submit. */
  hidden?: boolean;
}) {
  return (
    <div
      hidden={hidden}
      className={clsx(
        "rounded-2xl border border-edge bg-surface p-5 shadow-lg shadow-black/30",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="font-display text-[1.75rem] font-bold leading-tight text-gold">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 text-sm text-olive">{description}</p>
        ) : null}
      </div>
      {actions}
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-edge px-4 py-10 text-center text-sm text-cream/65">
      {children}
    </div>
  );
}

// A pulsing placeholder block, used by route-level loading.tsx skeletons so a
// navigation shows instant structure while the server render streams in.
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={clsx("animate-pulse rounded-md bg-raised motion-reduce:animate-none", className)}
      aria-hidden="true"
    />
  );
}

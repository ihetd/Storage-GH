"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";

// Top navigation; the page you are on is highlighted in gold.
export function NavLinks({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav className="hidden items-center gap-1 sm:flex">
      {links.map((l) => {
        const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            prefetch={true}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "rounded-md px-3 py-1.5 text-sm font-medium transition hover:bg-raised",
              active ? "bg-raised text-gold" : "text-cream/70 hover:text-cream",
            )}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}

// Phone-only bottom bar, clear of the home indicator.
export function TabBar({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  if (links.length < 2) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-edge bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
      <div className="flex">
        {links.map((l) => {
          const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              prefetch={true}
              aria-current={active ? "page" : undefined}
              className={clsx(
                "flex min-h-14 flex-1 items-center justify-center text-sm font-medium",
                active ? "text-gold" : "text-cream/65",
              )}
            >
              <span className={clsx("rounded-full px-4 py-1.5", active && "bg-raised")}>{l.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

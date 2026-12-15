"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";

const tabs: { href: string; label: string; short?: string; exact?: boolean }[] = [
  { href: "/dashboard", label: "Overview", exact: true },
  { href: "/dashboard/store", label: "Store" },
  { href: "/dashboard/products", label: "Products" },
  { href: "/dashboard/categories", label: "Categories" },
  { href: "/dashboard/variant-templates", label: "Variant templates", short: "Variants" },
  { href: "/dashboard/scheduled", label: "Scheduled" },
  { href: "/dashboard/employees", label: "Employees" },
];

export function DashboardTabs() {
  const pathname = usePathname();

  // On a phone every tab stays on screen: a sideways-scrolling row hid the
  // later tabs (and the one you were on) off the edge. Here they wrap into two
  // rows of chips; from tablet up it is the usual underlined row.
  return (
    <nav aria-label="Dashboard sections" className="mb-5 flex flex-wrap gap-1.5 sm:mb-6 sm:gap-1 sm:border-b sm:border-edge">
      {tabs.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "inline-flex min-h-11 items-center whitespace-nowrap rounded-full border px-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 motion-reduce:transition-none sm:-mb-px sm:min-h-0 sm:rounded-none sm:border-0 sm:border-b-2 sm:px-3 sm:py-2",
              active
                ? "border-gold/60 bg-raised text-gold sm:border-gold sm:bg-transparent"
                : "border-edge text-cream/65 hover:text-cream sm:border-transparent sm:text-cream/55",
            )}
          >
            {tab.short ? (
              <>
                <span className="sm:hidden">{tab.short}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </>
            ) : (
              tab.label
            )}
          </Link>
        );
      })}
    </nav>
  );
}

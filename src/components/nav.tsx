import Link from "next/link";
import { logout } from "@/lib/actions/auth";
import { canAccessDashboard, canAdjustStock } from "@/lib/roles";
import type { SessionUser } from "@/lib/rbac";
import { RoleBadge } from "@/components/role-badge";
import { SignOutButton } from "@/components/sign-out-button";
import { NavLinks, TabBar } from "@/components/nav-links";

export function Nav({ user }: { user: SessionUser }) {
  const links = [
    { href: "/", label: "Stock" },
    // Whoever may change stock may handle orders: confirming one changes stock.
    ...(canAdjustStock(user.role) ? [{ href: "/orders", label: "Orders" }] : []),
    ...(canAccessDashboard(user.role) ? [{ href: "/dashboard", label: "Dashboard" }] : []),
    ...(user.moneyAccess ? [{ href: "/money", label: "Money" }] : []),
  ];
  return (
    <>
    <header className="sticky top-0 z-20 border-b border-edge bg-ink/85 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="h-0.5 bg-maroon" />
      {/* Three columns so the logo sits exactly in the middle: page links on
          the left (tablet and up), account and sign-out on the right. */}
      <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4">
        <div className="min-w-0">
          <NavLinks links={links} />
        </div>

        <Link href="/" aria-label="GymHood Storage home" className="flex flex-col items-center gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
          <img src="/brand/wordmark-sand.svg" alt="GYMHOOD" width={92} height={22} className="h-[22px] w-auto sm:h-6" />
          <span className="eyebrow text-[0.5625rem] leading-none tracking-[0.35em]">Storage</span>
        </Link>

        <div className="flex items-center justify-end gap-3">
          <div className="hidden items-center gap-2 lg:flex">
            <span className="text-sm text-cream/70">{user.name || user.username}</span>
            <RoleBadge role={user.role} />
          </div>
          <form action={logout}>
            <SignOutButton />
          </form>
        </div>
      </div>
    </header>
    {/* On phones the page switcher sits at the bottom, under the thumb. */}
    <TabBar links={links} />
    </>
  );
}

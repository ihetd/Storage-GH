import Link from "next/link";
import { logout } from "@/lib/actions/auth";
import { canAccessDashboard } from "@/lib/roles";
import type { SessionUser } from "@/lib/rbac";
import { RoleBadge } from "@/components/role-badge";
import { SignOutButton } from "@/components/sign-out-button";
import { NavLinks, TabBar } from "@/components/nav-links";

export function Nav({ user }: { user: SessionUser }) {
  const links = [
    { href: "/", label: "Stock" },
    ...(canAccessDashboard(user.role) ? [{ href: "/dashboard", label: "Dashboard" }] : []),
    ...(user.moneyAccess ? [{ href: "/money", label: "Money" }] : []),
  ];
  return (
    <>
    <header className="sticky top-0 z-20 border-b border-edge bg-ink/85 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="h-0.5 bg-maroon" />
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
        <div className="flex items-center gap-6">
          <Link href="/" aria-label="GymHood Storage home" className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
            <img src="/brand/wordmark-sand.svg" alt="GYMHOOD" width={75} height={18} className="h-[18px] w-auto" />
            <span className="eyebrow hidden sm:inline">Storage</span>
          </Link>
          <NavLinks links={links} />
        </div>
        
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 sm:flex">
            <span className="text-sm text-cream/70">
              {user.name || user.username}
            </span>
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

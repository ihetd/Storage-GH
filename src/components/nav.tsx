import { logout } from "@/lib/actions/auth";
import { canAccessDashboard } from "@/lib/roles";
import type { SessionUser } from "@/lib/rbac";
import { RoleBadge } from "@/components/role-badge";
import { SignOutButton } from "@/components/sign-out-button";
import { NavLinks } from "@/components/nav-links";

export function Nav({ user }: { user: SessionUser }) {
  return (
    <header className="sticky top-0 z-20 border-b border-edge bg-ink/85 backdrop-blur">
      <div className="h-0.5 bg-gradient-to-r from-maroon via-gold/70 to-maroon" />
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
        <NavLinks
          links={[
            { href: "/", label: "Stock" },
            ...(canAccessDashboard(user.role) ? [{ href: "/dashboard", label: "Dashboard" }] : []),
            ...(user.moneyAccess ? [{ href: "/money", label: "Money" }] : []),
          ]}
        />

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
  );
}

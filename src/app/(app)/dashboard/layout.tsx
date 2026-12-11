import { requireRole } from "@/lib/rbac";
import { DashboardTabs } from "./dashboard-tabs";

// ADMIN gate for the whole dashboard. Every page below repeats requireRole
// itself: on in-app navigation Next re-renders only the page, not this layout,
// so a check that lived here alone would not run for those requests.
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireRole(["ADMIN"]);

  return (
    <div>
      <DashboardTabs />
      {children}
    </div>
  );
}

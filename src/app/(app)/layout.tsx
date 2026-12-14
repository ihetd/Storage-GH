import { requireUser } from "@/lib/rbac";
import { Nav } from "@/components/nav";

// Every page in this group requires a signed-in, active user: this sends anyone
// else to /login and gets the user for the nav. Each page and server action
// still checks for itself (lib/rbac.ts), because on in-app navigation Next
// re-renders the page without re-running this layout.
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();

  return (
    <div className="flex min-h-screen flex-col">
      <Nav user={user} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-6">
        {children}
      </main>
    </div>
  );
}

import Image from "next/image";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/rbac";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · GymHood Storage" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  // Already signed in? Skip the form.
  const user = await getCurrentUser();
  if (user) redirect("/");

  const { callbackUrl } = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <Image
            src="/brand/emblem-sand.webp"
            alt="GYMHOOD"
            width={132}
            height={144}
            priority
            className="mx-auto mb-6 h-36 w-auto"
          />
          <p className="eyebrow">Storage</p>
          <h1 className="mt-2 text-3xl font-bold text-gold">Sign in</h1>
          <p className="mt-2 text-sm text-olive">Stock and money for the GymHood team.</p>
        </div>

        <div className="rounded-2xl border border-edge bg-surface p-6 shadow-lg shadow-black/40">
          <div className="mx-auto mb-5 h-px w-12 bg-gold/70" />
          <LoginForm callbackUrl={callbackUrl || "/"} />
        </div>
      </div>
    </main>
  );
}

import type { Metadata } from "next";
import { ShopHeader } from "@/components/shop/header";

// The public store (gymhood.cc): Arabic, right to left, no sign-in.
export const metadata: Metadata = {
  title: { default: "جم هود · GYMHOOD", template: "%s · جم هود" },
  description: "جم هود، لبس جم عراقي. اطلب أونلاين والدفع عند الاستلام.",
  applicationName: "GYMHOOD",
  manifest: null,
  appleWebApp: { capable: false },
};

// The header lists the sections that have products on sale, so no page here is
// built ahead of time.
export const dynamic = "force-dynamic";

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="ar" dir="rtl" className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-sm focus:bg-cream focus:px-3 focus:py-2 focus:text-ink"
      >
        تخطي إلى المحتوى
      </a>
      <ShopHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="mt-12 border-t border-edge px-4 py-10 pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-center text-sm text-olive sm:px-8">
        <p className="text-cream/80">الدفع عند الاستلام · التوصيل لكل محافظات العراق</p>
        <p className="mt-4 flex justify-center gap-6">
          <a
            className="underline underline-offset-4 hover:text-cream"
            href="https://wa.me/9647713595591"
            target="_blank"
            rel="noopener noreferrer"
          >
            واتساب
          </a>
          <a
            className="underline underline-offset-4 hover:text-cream"
            href="https://instagram.com/gymhood.iq"
            target="_blank"
            rel="noopener noreferrer"
          >
            انستغرام
          </a>
        </p>
        <p className="mt-6" dir="ltr">
          GYMHOOD © 2026
        </p>
      </footer>
    </div>
  );
}

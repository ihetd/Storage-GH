"use client";

export default function ShopError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <h1 className="text-2xl font-bold text-gold">صار خلل</h1>
      <p className="mt-3 text-cream/85">ما كدرنا نفتح الصفحة. جرّب مرة ثانية.</p>
      <button
        type="button"
        onClick={reset}
        className="mt-6 inline-flex min-h-12 items-center rounded-sm bg-cream px-7 text-base font-bold text-ink hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
      >
        حاول مرة ثانية
      </button>
    </div>
  );
}

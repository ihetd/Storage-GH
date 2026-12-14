"use client";

// Wipes the offline copies of pages before signing out, so the next person on
// this phone can't open them without internet.
export function SignOutButton() {
  return (
    <button
      type="submit"
      onClick={() => {
        if ("caches" in window) {
          caches.keys().then((keys) => keys.filter((k) => k.startsWith("pages-")).forEach((k) => caches.delete(k)));
        }
      }}
      className="min-h-10 rounded-md border border-edge px-2.5 py-1.5 text-xs sm:px-3 sm:text-sm font-medium text-cream/80 transition hover:border-gold/40 hover:text-cream"
    >
      Sign out
    </button>
  );
}

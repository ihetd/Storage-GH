"use client";

import { useEffect, useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Registers the service worker and shows a bar while there is no internet. */
export function Offline() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => {
          // Signed-in pages only; skip on the login page.
          if (location.pathname === "/login" || !navigator.onLine) return;
          reg.active?.postMessage({ type: "warm", urls: ["/", "/orders", "/money", "/money/report", "/money/profit", "/dashboard"] });
        })
        .catch(() => {});
    }
  }, []);

  if (online) return null;
  return (
    <div role="status" className="sticky top-0 z-30 bg-warn-ink px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 text-center text-xs font-medium text-warn ring-1 ring-warn-edge">
      No internet. Showing the last saved data; changes need a connection.
    </div>
  );
}

import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// In dev, Next blocks cross-origin requests to dev-only assets — so opening the
// site from a phone on the same Wi-Fi (http://192.168.x.x:3000) would serve the
// HTML but never load the client JS, leaving every button dead. Allow this
// machine's own LAN addresses, looked up at startup so a new DHCP lease doesn't
// silently break it again. Dev-only; has no effect on the deployed site.
const lanOrigins = Object.values(networkInterfaces())
  .flat()
  .filter((n) => n && n.family === "IPv4" && !n.internal)
  .map((n) => n!.address);

// Product photos live in one public R2 bucket under products/. That exact
// prefix, and nothing else, may go through the image optimizer: an open pattern
// would let anyone resize arbitrary images on this project's quota. The
// allow-list and the component that decides whether to ask the optimizer
// (components/product-photo.tsx) both come from this one build-time value.
const photoBase = (process.env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  allowedDevOrigins: lanOrigins,
  env: {
    PRODUCT_PHOTO_PREFIX: photoBase ? `${photoBase}/products/` : "",
  },
  images: {
    remotePatterns: photoBase ? [new URL(`${photoBase}/products/**`)] : [],
    // Upload keys are random per file, so the bytes behind a photo URL never
    // change: keep each resized copy for a month instead of remaking it every
    // 4 hours (the default).
    minimumCacheTTL: 2678400,
  },
  // One app, two front doors. On the store's domain "/" is the shop home; on
  // every other host it stays the stock screen. Done here, in the routing
  // table, so no code runs in front of each request.
  async rewrites() {
    return {
      beforeFiles: ["gymhood.cc", "www.gymhood.cc", "shop.localhost"].map((value) => ({
        source: "/",
        has: [{ type: "host" as const, value }],
        destination: "/home",
      })),
      afterFiles: [],
      fallback: [],
    };
  },
  experimental: {
    // Imports carry pasted product photos; the default 1 MB action body would
    // reject a sheet with a handful of them. Vercel's own ceiling is 4.5 MB.
    serverActions: { bodySizeLimit: "4mb" },
    // Cache visited/prefetched page segments in the browser's client cache so
    // bouncing between pages (e.g. Stock <-> Dashboard) is instant instead of
    // re-fetching from the server every time. Dynamic pages default to 0s (no
    // caching); mutations still bust the cache via revalidatePath, so data
    // stays correct after edits.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
};

export default nextConfig;

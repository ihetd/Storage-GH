import Image from "next/image";

// Product photos are uploaded to one public R2 prefix (products/<uuid>.<ext>),
// often 600–800px and ~100 KB each. Shown raw, a 44px stock-grid thumbnail cost
// the whole upload: about 7 MB for a full stock page on a phone, fetched over a
// second connection to r2.dev, which sends no cache headers.
//
// Through the image optimizer the same thumbnail is a few KB of WebP, sized for
// the screen, cached for a month, and served from this app's own origin over
// the connection the page already has open.
//
// Only that prefix may be optimized. next.config.ts builds both the optimizer's
// allow-list and this value from R2_PUBLIC_BASE_URL at build time, so the two
// cannot disagree. Any other URL (a product saved with an outside link, a local
// setup without R2) is shown as-is: the optimizer would answer it with a 400
// and the picture would break.
const OPTIMIZABLE_PREFIX = process.env.PRODUCT_PHOTO_PREFIX ?? "";

export function isOptimizablePhoto(src: string): boolean {
  return (
    OPTIMIZABLE_PREFIX !== "" &&
    src.startsWith(OPTIMIZABLE_PREFIX) &&
    !src.includes("?")
  );
}

export function ProductPhoto({
  src,
  alt,
  size,
  className,
}: {
  src: string;
  alt: string;
  /** Rendered width and height in CSS pixels; the box is square. */
  size: number;
  className?: string;
}) {
  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      unoptimized={!isOptimizablePhoto(src)}
      className={className}
    />
  );
}

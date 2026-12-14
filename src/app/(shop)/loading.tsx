import { Skeleton } from "@/components/ui";

export default function ShopLoading() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8 sm:py-12" aria-busy="true">
      <Skeleton className="h-8 w-40" />
      <div className="mt-6 grid grid-cols-2 gap-x-2 gap-y-8 sm:grid-cols-3 sm:gap-x-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="aspect-[4/5] w-full rounded-sm" />
        ))}
      </div>
    </div>
  );
}

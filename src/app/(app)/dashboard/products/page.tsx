import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { Card, EmptyState, PageHeader, btnPrimary, btnSecondary } from "@/components/ui";
import { DeleteButton } from "@/components/delete-button";
import { archiveProduct, deleteProduct, restoreProduct } from "@/lib/actions/products";
import { RowAction } from "./row-action";

export const metadata = { title: "Products · Dashboard" };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireRole(["ADMIN"]);
  const archived = (await searchParams).show === "archived";

  const [archivedCount, activeCount] = await Promise.all([
    prisma.product.count({ where: { scheduled: false, archived: true } }),
    prisma.product.count({ where: { scheduled: false, archived: false } }),
  ]);
  const products = await prisma.product.findMany({
    where: { scheduled: false, archived },
    orderBy: { createdAt: "desc" },
    include: {
      category: true,
      variants: { select: { quantity: true } },
    },
  });

  return (
    <div>
      <PageHeader
        title="Products"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/dashboard/products/import" className={btnSecondary}>
              Import spreadsheet
            </Link>
            <Link href="/dashboard/products/new" className={btnPrimary}>
              + New product
            </Link>
          </div>
        }
      />

      {/* Active products, or the archive: kept, but off every working screen. */}
      <nav aria-label="Product lists" className="mb-4 flex flex-wrap gap-1.5">
        {[
          { href: "/dashboard/products", label: `In use ${activeCount}`, on: !archived },
          { href: "/dashboard/products?show=archived", label: `Archived ${archivedCount}`, on: archived },
        ].map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.on ? "page" : undefined}
            className="inline-flex min-h-10 items-center rounded-full border border-edge px-4 text-sm text-cream/70 hover:border-gold aria-[current=page]:border-gold aria-[current=page]:bg-raised aria-[current=page]:text-gold"
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {products.length === 0 && archived ? (
        <EmptyState>Nothing is archived.</EmptyState>
      ) : products.length === 0 ? (
        <EmptyState>
          No products yet.{" "}
          <Link
            href="/dashboard/products/new"
            className="font-medium text-gold hover:underline"
          >
            Create your first product
          </Link>
          .
        </EmptyState>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="hidden sm:table-header-group">
              <tr className="text-left text-xs uppercase tracking-wide text-cream/60">
                <th className="px-4 py-2 font-medium">Product</th>
                <th className="hidden px-4 py-2 font-medium sm:table-cell">Category</th>
                <th className="hidden px-4 py-2 font-medium sm:table-cell">Variants</th>
                <th className="px-4 py-2 font-medium">Total stock</th>
                <th className="hidden px-4 py-2 font-medium sm:table-cell">Cost</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const total = p.variants.reduce((s, v) => s + v.quantity, 0);
                return (
                  <tr key={p.id} className="block border-t border-edge/60 first:border-t-0 sm:table-row sm:first:border-t">
                    <td className="block px-4 pt-3 font-medium text-cream sm:table-cell sm:py-3">
                      <span dir="auto" className="block break-words text-left">{p.name}</span>
                      {/* On a phone the category, sizes and stock sit under the name. */}
                      <span className="block text-xs font-normal text-cream/60 sm:hidden">
                        <bdi>{p.category.name}</bdi> · {p.variants.length} {p.variants.length === 1 ? "size" : "sizes"} · {total} in stock
                      </span>
                    </td>
                    <td className="hidden px-4 py-3 text-cream/60 sm:table-cell">
                      {p.category.name}
                    </td>
                    <td className="hidden px-4 py-3 text-cream/60 sm:table-cell">
                      {p.variants.length}
                    </td>
                    <td className="hidden px-4 py-3 tabular-nums text-cream/60 sm:table-cell">{total}</td>
                    <td className="hidden px-4 py-3 tabular-nums text-cream/60 sm:table-cell">{p.costPrice === null ? "" : p.costPrice.toLocaleString("en-US")}</td>
                    <td className="block px-2 pb-1 sm:table-cell sm:px-4 sm:py-3 sm:text-right">
                      <span className="inline-flex items-center gap-2 sm:gap-3">
                        <Link
                          href={`/dashboard/products/${p.id}/edit`}
                          className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium text-gold hover:underline sm:min-h-0 sm:px-0 sm:text-xs"
                        >
                          Edit
                        </Link>
                        {archived ? (
                          <RowAction action={restoreProduct.bind(null, p.id)} label="Restore" />
                        ) : (
                          <RowAction action={archiveProduct.bind(null, p.id)} label="Archive" />
                        )}
                        <DeleteButton
                          action={deleteProduct.bind(null, p.id)}
                          confirmLabel="Delete product?"
                        />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

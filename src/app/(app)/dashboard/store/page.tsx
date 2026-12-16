import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { ListingRow } from "./listing-row";

export const metadata = { title: "Store · Dashboard" };

export default async function StorePage() {
  await requireRole(["ADMIN"]);

  const products = await prisma.product.findMany({
    where: { scheduled: false, archived: false },
    orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      imageUrl: true,
      shopVisible: true,
      shopTitle: true,
      shopSubtitle: true,
      shopDescription: true,
      price: true,
      category: { select: { name: true } },
      variants: { select: { quantity: true } },
    },
  });
  const live = products.filter((p) => p.shopVisible && p.price !== null).length;

  return (
    <div>
      <PageHeader
        title="Store"
        description={`What customers see on gymhood.cc. ${live} of ${products.length} products are on sale. A product shows only when it has a price and Show is ticked.`}
      />
      {products.length === 0 ? (
        <EmptyState>No products yet.</EmptyState>
      ) : (
        <Card className="p-0">
          {products.map((p) => (
            <ListingRow
              key={p.id}
              listing={{
                id: p.id,
                name: p.name,
                category: p.category.name,
                imageUrl: p.imageUrl,
                stock: p.variants.reduce((a, v) => a + v.quantity, 0),
                shopVisible: p.shopVisible,
                shopTitle: p.shopTitle,
                shopSubtitle: p.shopSubtitle,
                shopDescription: p.shopDescription,
                price: p.price,
              }}
            />
          ))}
        </Card>
      )}
    </div>
  );
}

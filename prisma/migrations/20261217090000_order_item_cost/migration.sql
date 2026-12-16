-- What one piece cost the shop when the order was written, so later changes
-- to a product's cost never rewrite past profit.
ALTER TABLE "OrderItem" ADD COLUMN "cost" INTEGER;

UPDATE "OrderItem" i
SET "cost" = p."costPrice"
FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
WHERE v."id" = i."productVariantId" AND i."cost" IS NULL;

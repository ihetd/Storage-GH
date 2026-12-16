-- An archived product is kept (sizes, photo, history) but taken off every
-- working screen: stock, orders, the shop. Restoring it is one flag.
ALTER TABLE "Product" ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Product_archived_idx" ON "Product"("archived");

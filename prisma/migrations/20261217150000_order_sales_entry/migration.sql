-- Sales reach the Money section when an order goes out in a delivery file.
-- salesAmount is what this order currently adds to its Money row.
ALTER TABLE "Order" ADD COLUMN "salesEntryId" TEXT;
ALTER TABLE "Order" ADD COLUMN "salesAmount" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "Order_salesEntryId_idx" ON "Order"("salesEntryId");

-- Who posted an order in the channel, and the Money row its commission went to.
ALTER TABLE "Order" ADD COLUMN "sender" TEXT;
ALTER TABLE "Order" ADD COLUMN "commissionEntryId" TEXT;

-- Rows the app keeps by itself (one commission row per person per month).
ALTER TABLE "MoneyEntry" ADD COLUMN "autoKey" TEXT;
CREATE INDEX "MoneyEntry_autoKey_idx" ON "MoneyEntry"("autoKey");

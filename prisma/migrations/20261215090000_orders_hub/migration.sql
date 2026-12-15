-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('STORE', 'TELEGRAM', 'MANUAL');

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'DRAFT';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "area" TEXT,
ADD COLUMN     "confirmedById" TEXT,
ADD COLUMN     "exportedAt" TIMESTAMP(3),
ADD COLUMN     "issues" TEXT[],
ADD COLUMN     "phone2" TEXT,
ADD COLUMN     "productText" TEXT,
ADD COLUMN     "rawMessage" TEXT,
ADD COLUMN     "source" "OrderSource" NOT NULL DEFAULT 'STORE',
ADD COLUMN     "stockTaken" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "telegramChatId" BIGINT,
ADD COLUMN     "telegramMessageId" INTEGER,
ADD COLUMN     "type" TEXT NOT NULL DEFAULT 'DEFAULT';

-- CreateIndex
CREATE INDEX "Order_status_createdAt_idx" ON "Order"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Order_telegramChatId_telegramMessageId_key" ON "Order"("telegramChatId", "telegramMessageId");


-- Every order that exists before this change came from the store, which takes
-- stock when the order is placed.
UPDATE "Order" SET "stockTaken" = true;

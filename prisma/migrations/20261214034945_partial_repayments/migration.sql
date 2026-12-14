-- CreateTable
CREATE TABLE "MoneyRepayment" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MoneyRepayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MoneyRepayment_date_idx" ON "MoneyRepayment"("date");

-- AddForeignKey
ALTER TABLE "MoneyRepayment" ADD CONSTRAINT "MoneyRepayment_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "MoneyEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing fully repaid entries become one repayment each, on their repaid date.
INSERT INTO "MoneyRepayment" ("id", "entryId", "amount", "date")
SELECT 'mig_' || "id", "id", "amount", "repaidAt"
FROM "MoneyEntry"
WHERE "paidBy" IS NOT NULL AND "repaidAt" IS NOT NULL;

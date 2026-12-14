-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "price" INTEGER,
ADD COLUMN     "shopDescription" TEXT,
ADD COLUMN     "shopSubtitle" TEXT,
ADD COLUMN     "shopTitle" TEXT,
ADD COLUMN     "shopVisible" BOOLEAN NOT NULL DEFAULT false;

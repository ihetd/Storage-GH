-- True while an order was confirmed by the AI and no person has looked at it yet.
ALTER TABLE "Order" ADD COLUMN "aiConfirmed" BOOLEAN NOT NULL DEFAULT false;

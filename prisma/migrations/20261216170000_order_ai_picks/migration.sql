-- What the AI read from a draft's message: the stock product and size for
-- each line. A suggestion only; a person still confirms.
ALTER TABLE "Order" ADD COLUMN "aiPicks" JSONB;

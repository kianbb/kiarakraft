-- Older lines keep their recorded title. Current translations cannot be
-- assumed to match the version the buyer saw.
ALTER TABLE "CartItem" ADD COLUMN "snapshotTitleEn" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "snapshotTitleEn" TEXT;

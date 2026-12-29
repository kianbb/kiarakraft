-- Existing saves cannot be backfilled from a possibly edited listing.
ALTER TABLE "WishlistItem"
  ADD COLUMN "snapshotTitle" TEXT,
  ADD COLUMN "snapshotTitleEn" TEXT,
  ADD COLUMN "snapshotImageUrl" TEXT;

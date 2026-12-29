BEGIN;

-- Never reconstruct a buyer's past view from a possibly edited listing.
-- Keep the same snapshot when a failed payment restores an order to the cart.
ALTER TABLE "CartItem" ADD COLUMN "snapshotTitle" TEXT, ADD COLUMN "snapshotImageUrl" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "snapshotTitle" TEXT, ADD COLUMN "snapshotImageUrl" TEXT;

COMMIT;

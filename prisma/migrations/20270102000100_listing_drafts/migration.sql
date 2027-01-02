BEGIN;

CREATE TABLE "ListingDraft" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "photos" TEXT[] NOT NULL,
    "content" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "savedAt" TIMESTAMP(3),
    "outcomes" JSONB,

    CONSTRAINT "ListingDraft_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ListingDraft_sellerId_fkey" FOREIGN KEY ("sellerId")
        REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ListingDraft_productId_fkey" FOREIGN KEY ("productId")
        REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ListingDraft_sellerId_createdAt_idx" ON "ListingDraft"("sellerId", "createdAt");
CREATE INDEX "ListingDraft_productId_idx" ON "ListingDraft"("productId");

COMMIT;

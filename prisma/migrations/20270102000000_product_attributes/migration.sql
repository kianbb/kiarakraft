BEGIN;

CREATE TYPE "ProductAttributeKey" AS ENUM (
    'MATERIAL', 'TECHNIQUE', 'REGION', 'DIMENSIONS', 'CARE'
);

CREATE TABLE "ProductAttribute" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "key" "ProductAttributeKey" NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "ProductAttribute_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductAttribute_productId_fkey" FOREIGN KEY ("productId")
        REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ProductAttribute_productId_key_key" ON "ProductAttribute"("productId", "key");

COMMIT;

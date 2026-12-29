CREATE TYPE "EventType" AS ENUM (
    'LISTING_CREATED', 'LISTING_SUBMITTED', 'LISTING_APPROVED',
    'LISTING_REJECTED', 'LISTING_PUBLISHED', 'PRODUCT_VIEWED',
    'ORDER_PLACED', 'PAYMENT_CONFIRMED', 'ORDER_SHIPPED',
    'ORDER_DELIVERED', 'RETURN_REQUESTED'
);

CREATE TYPE "EventActorRole" AS ENUM ('BUYER', 'SELLER', 'ADMIN', 'SYSTEM');

CREATE TABLE "Event" (
    "id" TEXT NOT NULL,
    "type" "EventType" NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorRole" "EventActorRole" NOT NULL,
    "actorId" TEXT,
    "productId" TEXT,
    "orderId" TEXT,
    "sellerId" TEXT,
    "properties" JSONB NOT NULL DEFAULT '{}',
    "locale" TEXT,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Event_type_occurredAt_idx" ON "Event"("type", "occurredAt");
CREATE INDEX "Event_productId_idx" ON "Event"("productId");

BEGIN;

CREATE TYPE "EventType" AS ENUM (
    'LISTING_CREATED', 'LISTING_SUBMITTED', 'LISTING_APPROVED',
    'LISTING_REJECTED', 'LISTING_PUBLISHED',
    'ORDER_PLACED', 'PAYMENT_CONFIRMED', 'ORDER_SHIPPED',
    'ORDER_DELIVERED', 'RETURN_REQUESTED'
);

CREATE TYPE "EventActorRole" AS ENUM ('BUYER', 'SELLER', 'ADMIN', 'SYSTEM');

CREATE TABLE "Event" (
    "id" TEXT NOT NULL,
    "type" "EventType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    "actorRole" "EventActorRole" NOT NULL,
    "actorId" TEXT,
    "productId" TEXT,
    "orderId" TEXT,
    "sellerId" TEXT,
    "properties" JSONB NOT NULL DEFAULT '{}',
    "locale" TEXT,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Event_actorId_occurredAt_idx" ON "Event"("actorId", "occurredAt");
CREATE INDEX "Event_type_occurredAt_idx" ON "Event"("type", "occurredAt");
CREATE INDEX "Event_productId_idx" ON "Event"("productId");

CREATE TABLE "ProductViewDaily" (
    "productId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ProductViewDaily_pkey" PRIMARY KEY ("productId", "day")
);

CREATE INDEX "ProductViewDaily_day_idx" ON "ProductViewDaily"("day");

COMMIT;

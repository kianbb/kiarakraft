-- Historical rows and outstanding reservations have no settlement metadata.
-- The restricted runtime can append a single settlement without UPDATE grants.
ALTER TABLE "AIUsage"
    ADD COLUMN "reservationId" TEXT,
    ADD COLUMN "provider" TEXT,
    ADD COLUMN "model" TEXT,
    ADD COLUMN "task" TEXT,
    ADD COLUMN "promptVersion" TEXT,
    ADD COLUMN "inputTokens" INTEGER,
    ADD COLUMN "outputTokens" INTEGER,
    ADD COLUMN "latencyMs" INTEGER,
    ADD COLUMN "success" BOOLEAN,
    ADD CONSTRAINT "AIUsage_reservationId_fkey"
        FOREIGN KEY ("reservationId") REFERENCES "AIUsage"("id")
        ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE UNIQUE INDEX "AIUsage_reservationId_key" ON "AIUsage"("reservationId");

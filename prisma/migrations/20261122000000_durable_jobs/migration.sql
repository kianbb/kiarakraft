BEGIN;

ALTER TABLE "Product" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;

CREATE TYPE "JobType" AS ENUM (
    'PRODUCT_TRANSLATION', 'PRODUCT_ENHANCEMENT', 'PRODUCT_ASSESSMENT', 'NOTIFICATION'
);
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "type" "JobType" NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 4,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "lastError" VARCHAR(160),
    "note" VARCHAR(160),
    "dedupeKey" TEXT,
    "sourceRevision" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "Job_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Job_attempts_check" CHECK ("attempts" BETWEEN 0 AND "maxAttempts" AND "maxAttempts" BETWEEN 1 AND 10),
    CONSTRAINT "Job_sourceRevision_check" CHECK ("sourceRevision" >= 0)
);

CREATE UNIQUE INDEX "Job_dedupeKey_key" ON "Job"("dedupeKey");
CREATE INDEX "Job_status_runAfter_id_idx" ON "Job"("status", "runAfter", "id");
CREATE INDEX "Job_status_lockedAt_id_idx" ON "Job"("status", "lockedAt", "id");
CREATE INDEX "Job_status_completedAt_id_idx" ON "Job"("status", "completedAt", "id");

CREATE TABLE "ProductEnhancementSuggestion" (
    "productId" TEXT NOT NULL,
    "sourceRevision" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "image" BYTEA,
    "imageMimeType" TEXT,
    CONSTRAINT "ProductEnhancementSuggestion_pkey" PRIMARY KEY ("productId"),
    CONSTRAINT "ProductEnhancementSuggestion_productId_fkey" FOREIGN KEY ("productId")
        REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

COMMIT;

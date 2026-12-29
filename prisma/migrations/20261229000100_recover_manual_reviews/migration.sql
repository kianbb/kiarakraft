-- Historical MANUAL_REVIEW fallback from lib/product-moderation.ts.
-- Deferred retries and in-flight work still own their current revision.
UPDATE "Product" AS p
SET "eligibilityStatus" = 'REVIEW',
    "eligibilityConfidence" = NULL,
    "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
WHERE p."eligibilityStatus" = 'PENDING'
  AND p."eligibilityReasons" = 'AI assessment unavailable - manual review required'
  AND NOT EXISTS (
    SELECT 1 FROM "Job" AS j
    WHERE j.type = 'PRODUCT_ASSESSMENT'
      AND j.payload->>'productId' = p.id
      AND j."sourceRevision" = p.revision
      AND j.status IN ('PENDING', 'RUNNING')
  );

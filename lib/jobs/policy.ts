export const MANUAL_REVIEW =
  'AI assessment unavailable - manual review required';
export const GALLERY_REVIEW_REASON = 'GALLERY_CHANGED';
export const JOB_TIMEOUT_MS = 120_000;
export const JOB_LEASE_SECONDS = 180;
export const MAX_BATCH_SIZE = 25;
// Phase 3C must add seller acceptance and rejection before enabling suggestions.
export const PRODUCT_ENHANCEMENT_ENABLED = false;

export function retryDelaySeconds(attempt: number) {
  return Math.min(30 * 2 ** (attempt - 1), 3600);
}

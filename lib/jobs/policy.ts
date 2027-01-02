export const JOB_TIMEOUT_MS = 120_000;
export const JOB_LEASE_SECONDS = 180;
export const MAX_BATCH_SIZE = 25;
// Superseded by maker-requested listing drafts. Keep hosted job types readable.
export const PRODUCT_ENHANCEMENT_ENABLED = false;

export function retryDelaySeconds(attempt: number) {
  return Math.min(30 * 2 ** (attempt - 1), 3600);
}

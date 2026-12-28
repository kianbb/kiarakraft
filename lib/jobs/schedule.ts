import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { isStagingDeployment } from '@/lib/deployment-policy';

// Register only after the business transaction commits. A missing request
// context or an interrupted invocation leaves the work for a later sweep.
export function scheduleJobs() {
  if (isStagingDeployment()) return;
  try {
    after(async () => {
      try {
        const { runJobs } = await import('./runner');
        await runJobs({ limit: 4, workerId: randomUUID() });
      } catch {
        console.error('Post-response job batch failed');
      }
    });
  } catch {
    // No request context, e.g. when a command-line task uses the same helper.
  }
}

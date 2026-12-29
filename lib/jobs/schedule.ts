import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { isStagingDeployment } from '@/lib/deployment-policy';

// Transactional producers wake a worker immediately after commit.
export function scheduleJobs() {
  scheduleBatch(false);
}

// Register in the route handler so the check runs after the API response.
export function scheduleDueJobs() {
  scheduleBatch(true);
}

function scheduleBatch(opportunistic: boolean) {
  if (isStagingDeployment()) return;
  try {
    after(async () => {
      try {
        if (opportunistic) {
          const { reserveDueBatch } = await import('./throttle');
          if (!(await reserveDueBatch())) return;
        }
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

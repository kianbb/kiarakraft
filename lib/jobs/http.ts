import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { isStagingDeployment } from '@/lib/deployment-policy';
import { deleteExpiredProductViews } from '@/lib/events';
import { prisma } from '@/lib/prisma';
import { MAX_BATCH_SIZE } from './policy';
import { deleteExpiredJobs, runJobs } from './runner';

const digest = (value: string) => createHash('sha256').update(value).digest();

export const runJobsRequest = (request: Request) => handle(request, false);
export const sweepJobsRequest = (request: Request) => handle(request, true);

async function handle(request: Request, sweep: boolean) {
  if (isStagingDeployment()) {
    return NextResponse.json({ error: 'Disabled in staging' }, { status: 503 });
  }
  const cronSecret = process.env.CRON_SECRET;
  if (
    !cronSecret ||
    !timingSafeEqual(
      digest(request.headers.get('authorization') ?? ''),
      digest(`Bearer ${cronSecret}`)
    )
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const counts = await runJobs({
      limit: sweep ? MAX_BATCH_SIZE : 4,
      workerId: randomUUID(),
    });
    if (sweep)
      return NextResponse.json({
        ...counts,
        deleted: await deleteExpiredJobs(),
        deletedProductViews: await deleteExpiredProductViews(prisma),
      });
    return NextResponse.json(counts);
  } catch {
    console.error('Job batch failed');
    return NextResponse.json({ error: 'Job batch failed' }, { status: 500 });
  }
}

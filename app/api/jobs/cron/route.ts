import { sweepJobsRequest } from '@/lib/jobs/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 150;

// Vercel Cron invokes its target with GET.
export const GET = sweepJobsRequest;

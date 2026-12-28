import { scheduleDueJobs } from '@/lib/jobs/schedule';
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await auth();
  if (session?.user?.role === 'ADMIN') scheduleDueJobs();
  if (!session?.user?.id || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const jobs = await prisma.job.findMany({
    where: { status: 'FAILED' },
    orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
    take: 50,
    select: {
      type: true,
      attempts: true,
      lastError: true,
      createdAt: true,
      updatedAt: true,
      completedAt: true,
    },
  });
  return NextResponse.json(
    { jobs },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

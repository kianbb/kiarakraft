import { redirect } from 'next/navigation';
import { scheduleDueJobs } from '@/lib/jobs/schedule';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function currentOperator() {
  const user = (await auth())?.user;
  if (!user?.id || user.role !== 'ADMIN') return null;
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { id: true, role: true, name: true, email: true },
  });
  if (account?.role !== 'ADMIN') return null;
  scheduleDueJobs();
  return account;
}

export async function requireOperator(locale: string) {
  const operator = await currentOperator();
  if (!operator) redirect(`/${locale}`);
  return operator;
}

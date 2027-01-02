import type { Prisma } from '@prisma/client';
import { redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { chooseLocale } from '@/i18n/request';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { scheduleDueJobs } from '@/lib/jobs/schedule';

export type SellerPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function readSellerPage<T>(
  params: SellerPageProps['params'],
  path: string,
  read: (
    tx: Prisma.TransactionClient,
    sellerId: string,
    locale: string
  ) => Promise<T>
) {
  const locale = chooseLocale((await params).locale);
  setRequestLocale(locale);
  const user = (await auth())?.user;
  const home = `/${locale}/seller`;
  if (!user?.id) {
    const query = new URLSearchParams({ callbackUrl: home + path });
    redirect(`/${locale}/auth/login?${query}`);
  }
  if (user.role !== 'SELLER') redirect(`/${locale}`);
  scheduleDueJobs();
  const data = await prisma
    .$transaction(
      async tx => {
        const profile = await tx.sellerProfile.findUniqueOrThrow({
          where: { userId: user.id },
          select: { id: true, verified: true, refusedAt: true },
        });
        return {
          verified: profile.verified,
          refused: !!profile.refusedAt,
          result: await read(tx, profile.id, locale),
        };
      },
      { isolationLevel: 'RepeatableRead' }
    )
    .catch(() => {
      console.error('Seller page unavailable', path);
      return null;
    });
  return { locale, home, userId: user.id, data };
}

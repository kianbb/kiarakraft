import { isStagingDeployment } from '@/lib/deployment-policy';
import { getTranslations } from 'next-intl/server';
import { Metadata } from 'next';
import Link from 'next/link';
import { auth } from '@/lib/auth';
import { Button } from '@/components/ui/button';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'sell' });

  return {
    title: t('pageTitle'),
    description: t('pageDescription'),
  };
}

export default async function SellPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'sell' });

  const staging = isStagingDeployment();
  const user = (await auth())?.user;
  const seller = user?.role === 'SELLER';
  const numbers = new Intl.NumberFormat(locale);
  return (
    <div className="mx-auto max-w-page px-gutter py-10 text-reading wrap-anywhere lg:py-16">
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="space-y-3">
          <h1 className="text-display font-extrabold">{t('title')}</h1>
          <p className="text-intro text-muted-foreground">
            {t('pageDescription')}
          </p>
        </header>
        <ol role="list" className="divide-y border-y">
          {(['account', 'listing', 'review'] as const).map((step, i) => (
            <li key={step} className="flex items-start gap-3 py-4">
              <span
                aria-hidden="true"
                className="grid size-control shrink-0 place-items-center rounded-full bg-muted font-bold text-primary"
              >
                {numbers.format(i + 1)}
              </span>
              <p className="min-w-0 self-center">
                {t(staging && step === 'listing' ? 'previewListing' : step)}
              </p>
            </li>
          ))}
        </ol>
        <section className="space-y-2">
          <h2 className="text-section font-bold">{t('prepare')}</h2>
          <p>{t(staging ? 'previewReady' : 'ready')}</p>
        </section>
        {user && !seller && (
          <p className="rounded-panel bg-warning-surface p-4 text-warning">
            {t('separateAccount')}
          </p>
        )}
        <Button asChild className="w-full text-center sm:w-auto">
          <Link
            href={
              seller
                ? `/${locale}/seller`
                : `/${locale}/auth/register?role=seller`
            }
          >
            {t(seller ? 'dashboard' : 'getStarted')}
          </Link>
        </Button>
      </div>
    </div>
  );
}

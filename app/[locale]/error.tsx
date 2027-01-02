'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations('info');
  const shop = useTranslations('shop');
  useEffect(() => {
    console.error('Localized route error boundary caught a render error');
    if (Sentry.isEnabled()) Sentry.captureException(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-gutter py-12 text-center wrap-anywhere lg:py-16">
      <h1 className="text-display font-extrabold">{t('failed')}</h1>
      <p className="text-intro text-muted-foreground">{t('failedHint')}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={retry}>{t('retry')}</Button>
        <Button asChild variant="outline">
          <Link href={`/${locale}`}>{shop('notFound.home')}</Link>
        </Button>
      </div>
    </div>
  );
}

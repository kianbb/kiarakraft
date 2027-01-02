import './globals.css';
import { headers } from 'next/headers';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import LocaleLayout from './[locale]/layout';

async function missingLocale() {
  return (await headers()).get('x-kk-locale') === 'en' ? 'en' : 'fa';
}

export async function generateMetadata() {
  const t = await getTranslations({
    locale: await missingLocale(),
    namespace: 'info',
  });
  return { title: t('missing'), robots: { index: false, follow: false } };
}

export default async function GlobalNotFound() {
  const locale = await missingLocale();
  const t = await getTranslations({ locale, namespace: 'info' });
  const shop = await getTranslations({ locale, namespace: 'shop' });
  return (
    <LocaleLayout params={Promise.resolve({ locale })}>
      <div className="mx-auto max-w-3xl space-y-4 px-gutter py-12 text-center wrap-anywhere lg:py-16">
        <h1 className="text-display font-extrabold">{t('missing')}</h1>
        <p className="text-intro text-muted-foreground">{t('missingHint')}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href={`/${locale}/explore`} prefetch={false}>
              {shop('browse')}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/${locale}`} prefetch={false}>
              {shop('notFound.home')}
            </Link>
          </Button>
        </div>
      </div>
    </LocaleLayout>
  );
}

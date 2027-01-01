import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';

export default async function ShopNotFound() {
  const locale = await getLocale();
  const t = await getTranslations({ locale, namespace: 'shop' });

  return (
    <div className="mx-auto max-w-page px-gutter py-12 text-center lg:py-16">
      <h1 className="text-display font-extrabold wrap-anywhere">
        {t('notFound.title')}
      </h1>
      <p className="mx-auto mt-2 max-w-sm text-reading text-muted-foreground">
        {t('notFound.description')}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href={`/${locale}/explore`} prefetch={false}>
            {t('browse')}
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={`/${locale}`} prefetch={false}>
            {t('notFound.home')}
          </Link>
        </Button>
      </div>
    </div>
  );
}

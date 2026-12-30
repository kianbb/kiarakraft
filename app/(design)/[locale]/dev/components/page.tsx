import { getTranslations } from 'next-intl/server';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Price } from '@/components/ui/price';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

export default async function ComponentsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'components' });

  return (
    <>
      <h1 className="text-display font-bold">{t('title')}</h1>

      <div className="mt-7 grid gap-5 md:grid-cols-2">
        <section aria-labelledby="buttons-heading">
          <Card className="h-full p-5">
            <h2
              id="buttons-heading"
              className="mb-4 text-section font-semibold"
            >
              {t('buttons')}
            </h2>
            <div className="flex flex-wrap gap-3">
              <Button type="button">{t('primary')}</Button>
              <Button type="button" variant="secondary">
                {t('secondary')}
              </Button>
              <Button type="button" variant="outline">
                {t('outline')}
              </Button>
              <Button type="button" variant="ghost">
                {t('ghost')}
              </Button>
              <Button type="button" variant="link">
                {t('link')}
              </Button>
              <Button type="button" variant="destructive">
                {t('danger')}
              </Button>
              <Button type="button" disabled>
                {t('disabled')}
              </Button>
              <Button type="button" size="icon" aria-label={t('add')}>
                <Plus aria-hidden="true" className="size-4" />
              </Button>
            </div>

            <h2 className="mt-6 mb-3 text-section font-semibold">
              {t('badges')}
            </h2>
            <div className="flex flex-wrap gap-2">
              <Badge>{t('primary')}</Badge>
              <Badge variant="secondary">{t('secondary')}</Badge>
              <Badge variant="outline">{t('outline')}</Badge>
              <Badge variant="handmade">{t('handmade')}</Badge>
              <Badge variant="success">{t('shipped')}</Badge>
              <Badge variant="warning">{t('toShip')}</Badge>
              <Badge variant="destructive">{t('danger')}</Badge>
            </div>
          </Card>
        </section>

        <section aria-labelledby="fields-heading">
          <Card className="h-full space-y-4 p-5">
            <h2 id="fields-heading" className="text-section font-semibold">
              {t('fields')}
            </h2>
            <div className="space-y-2">
              <label htmlFor="design-title" className="block font-semibold">
                {t('productName')}
              </label>
              <Input id="design-title" placeholder={t('productExample')} />
            </div>
            <div className="space-y-2">
              <label
                htmlFor="design-description"
                className="block font-semibold"
              >
                {t('description')}
              </label>
              <Input
                id="design-description"
                aria-invalid="true"
                aria-describedby="design-description-error"
              />
              <p
                id="design-description-error"
                className="text-caption text-destructive"
              >
                {t('required')}
              </p>
            </div>
            <div className="space-y-2">
              <label htmlFor="design-region" className="block font-semibold">
                {t('region')}
              </label>
              <Select>
                <SelectTrigger id="design-region">
                  <SelectValue placeholder={t('pickRegion')} />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    <SelectLabel>{t('regions')}</SelectLabel>
                    <SelectItem value="lalejin">{t('firstRegion')}</SelectItem>
                    <SelectItem value="kashan">{t('otherRegion')}</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </Card>
        </section>

        <section aria-labelledby="price-heading">
          <h2 id="price-heading" className="mb-3 text-section font-semibold">
            {t('cardAndPrice')}
          </h2>
          <Card className="p-5">
            <Price amount={485_000} className="text-section font-bold" />
          </Card>
        </section>

        <section aria-labelledby="empty-heading">
          <h2 id="empty-heading" className="mb-3 text-section font-semibold">
            {t('empty')}
          </h2>
          <EmptyState
            title={t('noDrafts')}
            description={t('noDraftsDescription')}
          />
        </section>

        <section aria-labelledby="skeleton-heading">
          <h2 id="skeleton-heading" className="mb-3 text-section font-semibold">
            {t('skeleton')}
          </h2>
          <Card className="flex items-center gap-4 p-5" role="status">
            <span className="sr-only">{t('loading')}</span>
            <Skeleton className="size-16 shrink-0" />
            <div className="w-full space-y-3">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </Card>
        </section>
      </div>
    </>
  );
}

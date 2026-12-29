import { getTranslations } from 'next-intl/server';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CraftFacts } from '@/components/ui/craft-facts';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { MakerCard } from '@/components/ui/maker-card';
import { Price } from '@/components/ui/price';
import { ProductCard } from '@/components/ui/product-card';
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
import { sampleBowl } from '../_fixture';

export default async function ComponentsPreview({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'designPreview' });

  return (
    <>
      <h1 className="text-display font-bold">{t('components.title')}</h1>

      <div className="mt-7 grid gap-5 md:grid-cols-2">
        <section aria-labelledby="buttons-heading">
          <Card className="h-full p-5">
            <h2
              id="buttons-heading"
              className="mb-4 text-section font-semibold"
            >
              {t('components.buttons')}
            </h2>
            <div className="flex flex-wrap gap-3">
              <Button type="button">{t('components.primary')}</Button>
              <Button type="button" variant="secondary">
                {t('components.secondary')}
              </Button>
              <Button type="button" variant="outline">
                {t('components.outline')}
              </Button>
              <Button type="button" variant="ghost">
                {t('components.ghost')}
              </Button>
              <Button type="button" variant="link">
                {t('components.link')}
              </Button>
              <Button type="button" variant="destructive">
                {t('components.danger')}
              </Button>
              <Button type="button" disabled>
                {t('components.disabled')}
              </Button>
              <Button
                type="button"
                size="icon"
                aria-label={t('seller.newListing')}
              >
                <Plus aria-hidden="true" className="size-4" />
              </Button>
            </div>

            <h2 className="mt-6 mb-3 text-section font-semibold">
              {t('components.badges')}
            </h2>
            <div className="flex flex-wrap gap-2">
              <Badge>{t('components.primary')}</Badge>
              <Badge variant="secondary">{t('components.secondary')}</Badge>
              <Badge variant="outline">{t('components.outline')}</Badge>
              <Badge variant="handmade">{t('bowl.handmade')}</Badge>
              <Badge variant="success">{t('seller.shipped')}</Badge>
              <Badge variant="warning">{t('seller.toShip')}</Badge>
              <Badge variant="destructive">{t('components.danger')}</Badge>
            </div>
          </Card>
        </section>

        <section aria-labelledby="fields-heading">
          <Card className="h-full space-y-4 p-5">
            <h2 id="fields-heading" className="text-section font-semibold">
              {t('components.fields')}
            </h2>
            <div className="space-y-2">
              <label htmlFor="design-title" className="block font-semibold">
                {t('components.productName')}
              </label>
              <Input id="design-title" placeholder={t('bowl.title')} />
            </div>
            <div className="space-y-2">
              <label
                htmlFor="design-description"
                className="block font-semibold"
              >
                {t('components.description')}
              </label>
              <Input
                id="design-description"
                aria-invalid="true"
                aria-describedby="design-description-error"
              />
              <p
                id="design-description-error"
                className="text-caption text-danger"
              >
                {t('components.required')}
              </p>
            </div>
            <div className="space-y-2">
              <label htmlFor="design-region" className="block font-semibold">
                {t('product.region')}
              </label>
              <Select dir={locale === 'fa' ? 'rtl' : 'ltr'}>
                <SelectTrigger id="design-region">
                  <SelectValue placeholder={t('components.pickRegion')} />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    <SelectLabel>{t('home.regions')}</SelectLabel>
                    <SelectItem value="lalejin">
                      {t('maker.location')}
                    </SelectItem>
                    <SelectItem value="kashan">
                      {t('components.otherRegion')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </Card>
        </section>

        <section aria-labelledby="product-card-heading" className="max-w-xs">
          <h2
            id="product-card-heading"
            className="mb-3 text-section font-semibold"
          >
            {t('components.productCard')}
          </h2>
          <ProductCard
            title={t('bowl.title')}
            maker={t('maker.name')}
            price={sampleBowl.price}
            image={{
              src: sampleBowl.src,
              alt: t('bowl.alt'),
              unoptimized: true,
              sizes: '20rem',
            }}
          />
        </section>

        <div className="space-y-5">
          <section aria-labelledby="maker-card-heading">
            <h2
              id="maker-card-heading"
              className="mb-3 text-section font-semibold"
            >
              {t('components.makerCard')}
            </h2>
            <MakerCard
              name={t('maker.name')}
              location={t('maker.location')}
              craft={t('maker.craft')}
              story={t('maker.story')}
            />
          </section>
          <section aria-labelledby="facts-heading">
            <h2 id="facts-heading" className="mb-3 text-section font-semibold">
              {t('product.craftHeading')}
            </h2>
            <Card className="px-5">
              <CraftFacts
                facts={[
                  { label: t('product.material'), value: t('bowl.material') },
                  { label: t('product.technique'), value: t('bowl.technique') },
                ]}
              />
            </Card>
          </section>
          <section aria-labelledby="price-heading">
            <h2 id="price-heading" className="mb-3 text-section font-semibold">
              {t('components.cardAndPrice')}
            </h2>
            <Card className="p-5">
              <Price
                amount={sampleBowl.price}
                className="text-section font-bold"
              />
            </Card>
          </section>
        </div>

        <section aria-labelledby="empty-heading">
          <h2 id="empty-heading" className="mb-3 text-section font-semibold">
            {t('components.empty')}
          </h2>
          <EmptyState
            title={t('seller.noDrafts')}
            description={t('seller.noDraftsDescription')}
          />
        </section>

        <section aria-labelledby="skeleton-heading">
          <h2 id="skeleton-heading" className="mb-3 text-section font-semibold">
            {t('components.skeleton')}
          </h2>
          <Card className="flex items-center gap-4 p-5" role="status">
            <span className="sr-only">{t('components.loading')}</span>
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

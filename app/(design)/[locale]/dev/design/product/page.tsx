import { RETURN_WINDOW_DAYS } from '@/lib/return-eligibility';
import { getTranslations } from 'next-intl/server';
import { PackageCheck, ShoppingBag } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CraftFacts } from '@/components/ui/craft-facts';
import { MakerCard } from '@/components/ui/maker-card';
import { Price } from '@/components/ui/price';
import { sampleBowl } from '../../_fixture';
import { Gallery } from './gallery';

export default async function ProductPreview({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'designPreview' });

  return (
    <>
      <div className="grid gap-7 lg:grid-cols-[6fr_5fr] lg:items-start lg:gap-12">
        <Gallery
          label={t('product.gallery')}
          full={t('product.fullView')}
          detail={t('product.detailView')}
          alt={t('bowl.alt')}
        />
        <div className="min-w-0 lg:pt-4">
          <Badge variant="handmade">{t('bowl.handmade')}</Badge>
          <h1 className="mt-3 text-display font-bold">{t('bowl.title')}</h1>
          <p className="mt-2 text-reading text-ink-soft">
            {t('bowl.byMaker', { maker: t('maker.name') })}
          </p>
          <p className="mt-5 max-w-prose text-reading">
            {t('bowl.description')}
          </p>

          <Card className="mt-6 p-5 sm:p-6">
            <dl className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <dt className="text-ink-soft">{t('product.itemPrice')}</dt>
                <dd className="text-section font-bold">
                  <Price amount={sampleBowl.price} />
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <dt className="text-ink-soft">{t('product.delivery')}</dt>
                <dd>
                  <Price amount={sampleBowl.delivery} />
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-seam pt-3 font-semibold">
                <dt>{t('product.total')}</dt>
                <dd>
                  <Price amount={sampleBowl.price + sampleBowl.delivery} />
                </dd>
              </div>
            </dl>
            <Button type="button" className="mt-4 w-full gap-2">
              <ShoppingBag aria-hidden="true" className="size-4" />
              {t('product.addToCart')}
            </Button>
          </Card>
        </div>
      </div>

      <div className="mt-section grid gap-8 md:grid-cols-2 lg:grid-cols-[6fr_5fr] lg:gap-12">
        <section aria-labelledby="craft-heading">
          <h2 id="craft-heading" className="mb-3 text-section font-semibold">
            {t('product.craftHeading')}
          </h2>
          <CraftFacts
            facts={[
              { label: t('product.material'), value: t('bowl.material') },
              { label: t('product.technique'), value: t('bowl.technique') },
              { label: t('product.region'), value: t('maker.location') },
              {
                label: t('product.size'),
                value: t('bowl.size', { diameter: 16, height: 6 }),
              },
              { label: t('product.care'), value: t('bowl.care') },
            ]}
          />
        </section>
        <section aria-labelledby="maker-heading">
          <h2 id="maker-heading" className="mb-3 text-section font-semibold">
            {t('maker.heading')}
          </h2>
          <MakerCard
            name={t('maker.name')}
            location={t('maker.location')}
            craft={t('maker.craft')}
            story={t('maker.story')}
          />
        </section>
      </div>

      <section
        aria-labelledby="terms-heading"
        className="mt-section flex items-start gap-3 border-t border-seam pt-6"
      >
        <PackageCheck
          aria-hidden="true"
          className="mt-1 size-5 shrink-0 text-turquoise-hover"
        />
        <div>
          <h2 id="terms-heading" className="text-section font-semibold">
            {t('product.termsHeading')}
          </h2>
          <p className="mt-2 text-ink-soft">
            {t('product.shippingTerms', { days: 3 })}
          </p>
          <p className="mt-1 text-ink-soft">
            {t('product.returnTerms', { days: RETURN_WINDOW_DAYS })}
          </p>
        </div>
      </section>
    </>
  );
}

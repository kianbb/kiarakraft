import Image from 'next/image';
import { ArrowRight, Hand, MapPin, Shapes } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { MakerCard } from '@/components/ui/maker-card';
import { ProductCard } from '@/components/ui/product-card';
import { sampleBowl } from '../../_fixture';

export default async function HomePreview({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'designPreview' });
  const entryPoints = [
    {
      id: 'crafts',
      title: t('home.crafts'),
      detail: t('maker.craft'),
      Icon: Shapes,
    },
    {
      id: 'region',
      title: t('home.regions'),
      detail: t('maker.location'),
      Icon: MapPin,
    },
    {
      id: 'makers',
      title: t('home.makers'),
      detail: t('maker.name'),
      Icon: Hand,
    },
  ];

  return (
    <>
      <section className="grid items-center overflow-hidden rounded-panel bg-clay md:grid-cols-[5fr_6fr]">
        <div className="px-6 pt-7 pb-1 md:p-10 lg:p-12">
          <h1 className="max-w-[19ch] text-display font-bold">
            {t('home.title')}
          </h1>
          <p className="mt-3 max-w-sm text-intro text-ink-soft">
            {t('home.intro')}
          </p>
        </div>
        <div className="relative mx-auto aspect-[5/4] w-full max-w-lg md:aspect-[6/5]">
          <Image
            src={sampleBowl.src}
            alt={t('bowl.alt')}
            fill
            loading="eager"
            unoptimized
            sizes="(min-width: 48rem) 50vw, 100vw"
            className="object-contain"
          />
        </div>
      </section>

      <nav aria-labelledby="explore-heading" className="mt-section">
        <h2 id="explore-heading" className="mb-4 text-section font-semibold">
          {t('home.explore')}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {entryPoints.map(({ id, title, detail, Icon }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className="flex min-h-control items-center gap-3 rounded-control border border-control-edge bg-porcelain px-4 py-3 transition-colors duration-(--duration-quick) hover:bg-clay"
              >
                <Icon
                  aria-hidden="true"
                  className="size-5 shrink-0 text-turquoise-hover"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-caption text-ink-soft">
                    {detail}
                  </span>
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-turquoise-hover rtl:rotate-180"
                />
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-section grid gap-9 lg:grid-cols-[3fr_2fr] lg:gap-12">
        <section id="crafts" aria-labelledby="products-heading">
          <h2 id="products-heading" className="mb-4 text-section font-semibold">
            {t('home.products')}
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:gap-5">
            <li>
              <ProductCard
                title={t('bowl.title')}
                maker={t('maker.name')}
                price={sampleBowl.price}
                image={{
                  src: sampleBowl.src,
                  alt: t('bowl.alt'),
                  unoptimized: true,
                  sizes: '(min-width: 64rem) 25vw, 50vw',
                }}
              />
            </li>
            <li>
              <ProductCard
                title={t('home.secondBowl')}
                maker={t('maker.name')}
                price={360_000}
                image={{
                  src: sampleBowl.src,
                  alt: t('bowl.alt'),
                  unoptimized: true,
                  sizes: '(min-width: 64rem) 25vw, 50vw',
                }}
              />
            </li>
          </ul>
        </section>

        <div className="space-y-7">
          <section id="region" aria-labelledby="region-heading">
            <h2 id="region-heading" className="mb-4 text-section font-semibold">
              {t('home.regions')}
            </h2>
            <Card className="p-5">
              <p className="font-semibold">{t('maker.location')}</p>
              <p className="mt-2 text-ink-soft">{t('home.regionStory')}</p>
            </Card>
          </section>
          <section id="makers" aria-labelledby="makers-heading">
            <h2 id="makers-heading" className="mb-4 text-section font-semibold">
              {t('home.makers')}
            </h2>
            <MakerCard
              name={t('maker.name')}
              location={t('maker.location')}
              craft={t('maker.craft')}
              story={t('maker.story')}
            />
          </section>
        </div>
      </div>
    </>
  );
}

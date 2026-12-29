import { Plus } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Price } from '@/components/ui/price';
import { sampleBowl } from '../../_fixture';

const orders = [
  {
    number: 104,
    date: '2026-12-29',
    amount: sampleBowl.price,
    status: 'toShip',
    tone: 'warning',
  },
  {
    number: 103,
    date: '2026-12-27',
    amount: sampleBowl.price,
    status: 'shipped',
    tone: 'success',
  },
] as const;

export default async function SellerPreview({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const [t, format] = await Promise.all([
    getTranslations({ locale, namespace: 'designPreview' }),
    getFormatter({ locale }),
  ]);
  const dateFormat = new Intl.DateTimeFormat(
    locale === 'fa' ? 'fa-IR-u-ca-persian-nu-arabext' : 'en-US',
    {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-caption font-semibold text-turquoise-hover">
            {t('maker.name')}
          </p>
          <h1 className="mt-1 text-display font-bold">{t('seller.title')}</h1>
        </div>
        <Button type="button" className="gap-2">
          <Plus aria-hidden="true" className="size-4" />
          {t('seller.newListing')}
        </Button>
      </div>

      <dl className="mt-7 grid grid-cols-3 gap-2 sm:gap-4">
        {[
          { label: t('seller.awaitingShipment'), value: 1 },
          { label: t('seller.published'), value: 2 },
          { label: t('seller.drafts'), value: 0 },
        ].map(({ label, value }) => (
          <Card
            key={label}
            className="flex flex-col-reverse justify-end gap-1 p-3 sm:p-5"
          >
            <dt className="text-caption text-ink-soft">{label}</dt>
            <dd className="text-section font-bold">{format.number(value)}</dd>
          </Card>
        ))}
      </dl>

      <div className="mt-section grid items-start gap-8 lg:grid-cols-[3fr_2fr]">
        <section aria-labelledby="orders-heading">
          <h2 id="orders-heading" className="mb-4 text-section font-semibold">
            {t('seller.orders')}
          </h2>
          <Card>
            <ul className="divide-y divide-seam">
              {orders.map(order => (
                <li
                  key={order.number}
                  className="flex flex-wrap justify-between gap-3 p-4 sm:p-5"
                >
                  <div>
                    <h3 className="font-semibold">
                      {t('seller.orderNumber', { number: order.number })}
                    </h3>
                    <p className="text-caption text-ink-soft">
                      {t('bowl.title')}
                    </p>
                    <time
                      dateTime={order.date}
                      className="text-caption text-ink-soft"
                    >
                      {dateFormat.format(new Date(order.date))}
                    </time>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <Badge variant={order.tone}>
                      {t(`seller.${order.status}`)}
                    </Badge>
                    <Price amount={order.amount} className="font-semibold" />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </section>

        <section aria-labelledby="drafts-heading">
          <h2 id="drafts-heading" className="mb-4 text-section font-semibold">
            {t('seller.drafts')}
          </h2>
          <EmptyState
            title={t('seller.noDrafts')}
            description={t('seller.noDraftsDescription')}
          />
        </section>
      </div>
    </>
  );
}

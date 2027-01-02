import { getTranslations } from 'next-intl/server';
import {
  Bullets,
  Definitions,
  InfoPage,
  legalDates,
  pageMetadata,
  pageText,
  supportPhone,
  type PageProps,
} from '@/components/InfoPage';

export const generateMetadata = pageMetadata('shipping');

export default async function ShippingPage(props: PageProps) {
  const { locale, t } = await pageText(props, 'shipping');
  const labels = await getTranslations({ locale, namespace: 'info' });
  const numbers = new Intl.NumberFormat(locale);
  // These are the published amounts under review, independent of checkout.
  function rates(rows: [string, string, string, number][]) {
    return (
      <dl className="divide-y">
        {rows.map(([method, description, days, price]) => (
          <div className="space-y-1 py-3" key={method}>
            <dt className="text-intro font-semibold">{t(method)}</dt>
            <dd>{t(description)}</dd>
            <dd className="flex flex-wrap justify-between gap-x-4">
              <span>{t(days)}</span>
              <strong>
                {numbers.format(price)} {locale === 'fa' ? 'تومان' : 'Toman'}
              </strong>
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  function list(heading: string, keys: string[]) {
    return (
      <div className="space-y-2">
        <h3 className="text-intro font-semibold">{t(heading)}</h3>
        <Bullets items={keys.map(key => t(key))} />
      </div>
    );
  }
  return (
    <InfoPage
      title={t('title')}
      intro={
        <>
          <p>{t('description')}</p>
          {legalDates(locale, t('lastUpdated'), t('effectiveDate'))}
          <p>{t('shippingNotice')}</p>
        </>
      }
      contents={labels('contents')}
      sections={[
        {
          id: 'domesticShipping',
          title: t('domesticShipping'),
          body: (
            <>
              <p>{t('domesticDescription')}</p>
              {rates([
                ['expressDelivery', 'expressDescription', 'expressDays', 50000],
                [
                  'standardDelivery',
                  'standardDescription',
                  'standardDays',
                  30000,
                ],
                ['economyDelivery', 'economyDescription', 'economyDays', 20000],
              ])}
              <p>
                <strong>{t('freeShipping')}</strong>{' '}
                {t('freeShippingDescription')}
              </p>
            </>
          ),
        },
        {
          id: 'internationalShipping',
          title: t('internationalShipping'),
          body: (
            <>
              <p>{t('internationalDescription')}</p>
              {rates([
                ['middleEast', 'middleEastCountries', 'middleEastDays', 150000],
                ['europe', 'europeCountries', 'europeDays', 250000],
                [
                  'northAmerica',
                  'northAmericaCountries',
                  'northAmericaDays',
                  300000,
                ],
                [
                  'restOfWorld',
                  'restOfWorldCountries',
                  'restOfWorldDays',
                  350000,
                ],
              ])}
              <p>
                <strong>{locale === 'fa' ? 'توجه:' : 'Note:'}</strong>{' '}
                {t('customsNote')}
              </p>
            </>
          ),
        },
        {
          id: 'processingTimes',
          title: t('processingTimes'),
          body: (
            <>
              <h3 className="text-intro font-semibold">
                {t('standardProcessing')}
              </h3>
              <Definitions
                items={[
                  [t('readyMadeItems'), t('readyMadeDays')],
                  [t('customOrders'), t('customOrdersDays')],
                  [t('bulkOrders'), t('bulkOrdersDays')],
                ]}
              />
              {list('factorsAffectingProcessing', [
                'artisanAvailability',
                'productComplexity',
                'materialSourcing',
                'seasonalDemand',
              ])}
            </>
          ),
        },
        {
          id: 'packagingProtection',
          title: t('packagingProtection'),
          body: (
            <>
              {list('productProtection', [
                'highQualityPackaging',
                'cushioningFragile',
                'waterproofWrapping',
                'clearLabeling',
              ])}
              {list('sustainablePackaging', [
                'recycledMaterials',
                'biodegradablePackaging',
                'minimalPackaging',
                'reusableContainers',
              ])}
            </>
          ),
        },
        {
          id: 'trackingDelivery',
          title: t('trackingDelivery'),
          body: (
            <Definitions
              items={[
                'domesticTracking',
                'internationalTracking',
                'deliveryAttempts',
              ].map(key => [t(key), t(key + 'Description')])}
            />
          ),
        },
        {
          id: 'shippingRestrictions',
          title: t('shippingRestrictions'),
          body: (
            <>
              {list('prohibitedItems', [
                'antiques',
                'preciousMetals',
                'culturalHeritage',
                'hazardousMaterials',
                'specialPermits',
              ])}
              {list('restrictedItems', [
                'largeTextiles',
                'ceramicItems',
                'foodProducts',
                'plantMaterials',
              ])}
            </>
          ),
        },
        {
          id: 'shippingSupport',
          title: t('shippingSupport'),
          body: (
            <>
              <p>{t('supportDescription')}</p>
              <Definitions
                items={[
                  [
                    t('generalInquiries'),
                    <bdi key="shipping">shipping@kiarakraft.com</bdi>,
                  ],
                  [
                    t('orderTracking'),
                    <bdi key="tracking">track@kiarakraft.com</bdi>,
                  ],
                  [t('internationalSupport'), supportPhone(locale)],
                  [t('hours'), t('supportHours')],
                  [t('responseTime'), t('supportResponseTime')],
                  [
                    t('emergency'),
                    <bdi key="phone" dir="ltr">
                      {locale === 'fa'
                        ? '+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹'
                        : '+98 912 345 6789'}
                    </bdi>,
                  ],
                ]}
              />
            </>
          ),
        },
      ]}
    />
  );
}

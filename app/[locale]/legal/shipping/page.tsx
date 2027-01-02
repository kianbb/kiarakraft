import { ShippingOptions } from '@/components/checkout/ShippingOptions';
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
  const checkout = await getTranslations({ locale, namespace: 'checkout' });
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
              <ShippingOptions locale={locale} t={checkout} />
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
              items={['domesticTracking', 'deliveryAttempts'].map(key => [
                t(key),
                t(key + 'Description'),
              ])}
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
                  [t('phoneSupport'), supportPhone(locale)],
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

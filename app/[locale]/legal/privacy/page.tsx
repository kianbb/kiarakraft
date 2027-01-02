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

export const generateMetadata = pageMetadata('privacy');

export default async function PrivacyPage(props: PageProps) {
  const { locale, t } = await pageText(props, 'privacy');
  const labels = await getTranslations({ locale, namespace: 'info' });
  const topics = (id: string, keys: string[]) => ({
    id,
    title: t(id + '.title'),
    body: keys.map(key => (
      <div key={key}>
        <h3 className="text-intro font-semibold">{t(`${id}.${key}.title`)}</h3>
        <p>{t(`${id}.${key}.content`)}</p>
      </div>
    )),
  });
  const list = (id: string, keys: string[]) => ({
    id,
    title: t(id + '.title'),
    body: (
      <>
        {id !== 'howWeUse' && <p>{t(id + '.intro')}</p>}
        <Bullets items={keys.map(key => t(id + '.' + key))} />
      </>
    ),
  });
  return (
    <InfoPage
      title={t('title')}
      intro={
        <>
          <p>{t('description')}</p>
          {legalDates(locale, t('lastUpdated'), t('effectiveDate'))}
        </>
      }
      numberClauses={new Intl.NumberFormat(locale)}
      contents={labels('contents')}
      sections={[
        topics('informationCollect', ['personal', 'usage', 'device']),
        list('howWeUse', [
          'process',
          'communicate',
          'improve',
          'prevent',
          'marketing',
          'comply',
        ]),
        {
          id: 'informationSharing',
          title: t('informationSharing.title'),
          body: (
            <>
              <p>{t('informationSharing.intro')}</p>
              <Definitions
                labelLang="en"
                items={[
                  ['Sellers:', t('informationSharing.sellers')],
                  [
                    'Service Providers:',
                    t('informationSharing.serviceProviders'),
                  ],
                  ['Legal Authorities:', t('informationSharing.legal')],
                  ['Business Transfers:', t('informationSharing.business')],
                ]}
              />
            </>
          ),
        },
        list('dataSecurity', ['ssl', 'secure', 'monitoring', 'training']),
        list('yourRights', [
          'access',
          'correct',
          'delete',
          'export',
          'optOut',
          'restrict',
        ]),
        topics('cookies', ['essential', 'analytics', 'marketing']),
        ...['childrens', 'international', 'policyChanges'].map(id => ({
          id,
          title: t(id + '.title'),
          body: <p>{t(id + '.content')}</p>,
        })),
        {
          id: 'contact',
          title: t('contact.title'),
          body: (
            <>
              <p>{t('contact.intro')}</p>
              <Definitions
                items={[
                  [
                    t('contact.email'),
                    <bdi key="email">privacy@kiarakraft.com</bdi>,
                  ],
                  [t('contact.phone'), supportPhone(locale)],
                  [t('contact.address'), t('contact.addressValue')],
                  [t('contact.responseTime'), t('contact.responseTimeValue')],
                ]}
              />
            </>
          ),
        },
      ]}
    />
  );
}

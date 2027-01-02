import { bankTransfer } from '@/lib/payments/methods';
import { getTranslations } from 'next-intl/server';
import {
  Bullets,
  Definitions,
  InfoPage,
  LegalContact,
  legalDates,
  pageMetadata,
  pageText,
  type PageProps,
} from '@/components/InfoPage';

export const generateMetadata = pageMetadata('terms');

export default async function TermsPage(props: PageProps) {
  const { locale, t } = await pageText(props, 'terms');
  const labels = await getTranslations({ locale, namespace: 'info' });
  const checkout = await getTranslations({ locale, namespace: 'checkout' });
  const method = checkout(bankTransfer.label).toLocaleLowerCase(locale);
  const clauses = (group: string, keys: string[]) =>
    keys.map(key => (
      <div key={key}>
        <h3 className="text-intro font-semibold">
          {t(`${group}.${key}.title`)}
        </h3>
        <p>{t(`${group}.${key}.content`, { method })}</p>
      </div>
    ));
  const paragraph = (id: string) => ({
    id,
    title: t(id + '.title'),
    body: <p>{t(id + '.content')}</p>,
  });
  return (
    <InfoPage
      title={t('title')}
      intro={
        <>
          <p>{t('description')}</p>
          {legalDates(locale, labels('lastUpdated'), '2027-01-02')}
          <p>{t('pilotScope')}</p>
        </>
      }
      numberClauses={new Intl.NumberFormat(locale)}
      contents={labels('contents')}
      sections={[
        paragraph('acceptance'),
        {
          id: 'definitions',
          title: t('definitions.title'),
          body: (
            <Definitions
              items={['platform', 'user', 'seller', 'buyer', 'content'].map(
                key => [labels(key), t('definitions.' + key)]
              )}
            />
          ),
        },
        {
          id: 'sellerTerms',
          title: t('sellerTerms.title'),
          body: clauses('sellerTerms', [
            'verification',
            'quality',
            'commission',
          ]),
        },
        {
          id: 'paymentTerms',
          title: t('paymentTerms.title'),
          body: clauses('paymentTerms', ['methods', 'processing', 'refunds']),
        },
        {
          id: 'userConduct',
          title: t('userConduct.title'),
          body: (
            <>
              <p>{t('userConduct.intro')}</p>
              <Bullets
                items={[
                  'fraud',
                  'infringement',
                  'harassment',
                  'spam',
                  'illegal',
                ].map(key => t('userConduct.' + key))}
              />
            </>
          ),
        },
        ...[
          'intellectualProperty',
          'privacyPolicy',
          'limitation',
          'governingLaw',
          'changes',
        ].map(paragraph),
        {
          id: 'contact',
          title: t('contact.title'),
          body: (
            <>
              <p>{t('contact.intro')}</p>
              <LegalContact
                locale={locale}
                link={labels('contact')}
                emailLabel={t('contact.email')}
                phoneLabel={t('contact.phone')}
                details={[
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

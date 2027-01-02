import { getTranslations } from 'next-intl/server';
import {
  Definitions,
  InfoPage,
  pageMetadata,
  pageText,
  LegalContact,
  type PageProps,
} from '@/components/InfoPage';

export const generateMetadata = pageMetadata('refunds');

export default async function RefundsPage(props: PageProps) {
  const { locale, t } = await pageText(props, 'refunds');
  const labels = await getTranslations({ locale, namespace: 'info' });
  const points = (id: string, keys: [string, string][]) => ({
    id,
    title: t(id),
    body: (
      <Definitions items={keys.map(([label, text]) => [t(label), t(text)])} />
    ),
  });
  const steps = (id: string, keys: [string, string][]) => ({
    id,
    title: t(id),
    body: (
      <ol
        role="list"
        className="list-decimal space-y-4 ps-6 marker:font-semibold rtl:list-[persian]"
      >
        {keys.map(([label, text]) => (
          <li key={label}>
            <h3 className="font-semibold">{t(label)}</h3>
            <p>{t(text)}</p>
          </li>
        ))}
      </ol>
    ),
  });
  return (
    <InfoPage
      title={t('title')}
      intro={
        <>
          <p>{t('description')}</p>
          <p className="font-semibold text-foreground">{t('pilotScope')}</p>
          <p>{t('timelineNotice')}</p>
        </>
      }
      contents={labels('contents')}
      sections={[
        steps('refundTimeline', [
          ['request', 'requestPeriod'],
          ['review', 'reviewPeriod'],
          ['decision', 'decisionPeriod'],
          ['processing', 'processingPeriod'],
        ]),
        points('eligibleForRefund', [
          ['defectiveProducts', 'defectiveDescription'],
          ['shippingDamage', 'shippingDamageDescription'],
          ['significantlyMisdescribed', 'significantlyMisdescribedDescription'],
          ['notReceived', 'notReceivedDescription'],
        ]),
        points('notEligibleForRefund', [
          ['customOrders', 'customOrdersDescription'],
          ['usedItems', 'usedItemsDescription'],
          ['finalSaleItems', 'finalSaleItemsDescription'],
        ]),
        steps('howToRequestRefund', [
          ['startRequest', 'startRequestDescription'],
          ['keepDocumentation', 'documentationDescription'],
          ['waitForReview', 'waitDescription'],
          ['returnIfApproved', 'returnDescription'],
        ]),
        points('specialConditions', [
          ['handmadeVariations', 'handmadeVariationsDescription'],
          ['internationalOrders', 'internationalOrdersDescription'],
        ]),
        {
          id: 'needHelp',
          title: t('needHelp'),
          body: (
            <>
              <p>{t('needHelpDescription')}</p>
              <LegalContact
                locale={locale}
                link={labels('contact')}
                emailLabel={t('email')}
                phoneLabel={t('phone')}
                details={[
                  [t('hours'), t('hoursValue')],
                  [t('responseTime'), t('responseTimeValue')],
                ]}
              />
            </>
          ),
        },
      ]}
    />
  );
}

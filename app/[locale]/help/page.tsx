import { publicContact } from '@/lib/public-contact';
import { isStagingDeployment } from '@/lib/deployment-policy';
import { getTranslations } from 'next-intl/server';
import { bankTransfer } from '@/lib/payments/methods';
import Link from 'next/link';
import {
  InfoPage,
  infoLink,
  pageMetadata,
  pageText,
  type PageProps,
} from '@/components/InfoPage';

export const generateMetadata = pageMetadata('help');

export default async function HelpPage(props: PageProps) {
  const { locale, t } = await pageText(props, 'help');
  const { email, phone } = publicContact();
  const staging = isStagingDeployment();
  const checkout = await getTranslations({ locale, namespace: 'checkout' });
  function link(path: string) {
    return function renderLink(children: React.ReactNode) {
      return (
        <Link href={`/${locale}/${path}`} prefetch={false} className={infoLink}>
          {children}
        </Link>
      );
    };
  }
  const links = {
    method: checkout(bankTransfer.label),
    cart: link('cart'),
    checkout: link('checkout'),
    orders: link('account/orders'),
    returns: link('legal/refunds'),
    delivery: link('legal/shipping'),
    saved: link('account/wishlist'),
    sell: link('sell'),
    products: link('seller/products'),
    password: link('forgot-password'),
    contact: link('contact'),
  };
  function answer(key: string) {
    if (staging && ['password', 'transfer', 'photos', 'openShop'].includes(key))
      return t('preview.' + key);
    return t.rich(`faq.${key}.answer`, links);
  }
  function group(id: string, questions: string[]) {
    return {
      id,
      title: t(id),
      body: (
        <div className="space-y-6">
          {questions.map(key => (
            <div key={key} className="space-y-1">
              <h3 className="text-intro font-semibold">
                {t(`faq.${key}.question`)}
              </h3>
              <p>{answer(key)}</p>
            </div>
          ))}
        </div>
      ),
    };
  }
  return (
    <InfoPage
      title={t('title')}
      intro={t('subtitle')}
      sections={[
        group('buyers', [
          'howToOrder',
          'transfer',
          'tracking',
          'returns',
          'saving',
          'password',
          'language',
        ]),
        group('makers', ['openShop', 'visibility', 'photos']),
      ]}
    >
      <div className="space-y-2 border-t pt-6">
        <p>{t.rich('support', links)}</p>
        {email && (
          <p>
            <bdi>{email}</bdi>
          </p>
        )}
        {phone && (
          <p>
            <bdi dir="ltr">{phone}</bdi>
          </p>
        )}
      </div>
    </InfoPage>
  );
}

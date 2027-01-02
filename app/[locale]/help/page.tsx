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
              <p>{t.rich(`faq.${key}.answer`, links)}</p>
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
      <p className="border-t pt-6">{t.rich('support', links)}</p>
    </InfoPage>
  );
}

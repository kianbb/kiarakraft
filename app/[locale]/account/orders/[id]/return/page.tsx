import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { purchasePage, Thumbnail } from '@/components/checkout/PurchaseSummary';
import { OrderHeader } from '@/components/order/Submission';
import { SameUser } from '@/components/SameUser';
import { buyerOrder, type OrderPageProps } from '@/lib/buyer-order';
import { contentLang } from '@/lib/persian-text';
import { ReturnForm, StoredReturn } from './ReturnForm';

export default async function ReturnPage({ params }: OrderPageProps) {
  const { order, locale, userId, receiptPath } = await buyerOrder(
    params,
    'return'
  );
  const t = await getTranslations({ locale, namespace: 'returns' });
  const block = order.returnIneligibility;
  const requested = order.items.filter(item => item.returnRequest);
  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <div className="mx-auto max-w-3xl space-y-6">
          <OrderHeader path={receiptPath} title={t('requestReturn')} />
          <ReturnForm
            key={order.id}
            orderId={order.id}
            items={order.returnable.map(
              ({ id, title, image, quantity, unitPriceToman }) => ({
                id,
                title,
                image,
                quantity,
                unitPriceToman,
              })
            )}
          >
            {!order.returnable.length && (
              <div className="space-y-2 rounded-panel bg-muted p-4">
                <h2 className="text-intro font-bold">
                  {t('noReturnableItems')}
                </h2>
                {block === 'expired' && <p>{t('expired')}</p>}
                {block === 'delivery_unconfirmed' && (
                  <>
                    <p>{t('deliveryUnconfirmed')}</p>
                    <Link
                      href={`/${locale}/contact`}
                      className="inline-flex min-h-control items-center text-primary underline"
                    >
                      {t('contactSupport')}
                    </Link>
                  </>
                )}
                {!block && requested.length > 0 && (
                  <p>{t('allItemsReturned')}</p>
                )}
              </div>
            )}
            {requested.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-intro font-bold">{t('requested')}</h2>
                {requested.map(item => (
                  <div
                    key={item.id}
                    className="flex flex-wrap gap-4 border-t pt-4"
                  >
                    <Thumbnail small src={item.image} />
                    <div className="min-w-0 grow basis-40 space-y-2">
                      <h3 className="font-bold">
                        <bdi lang={contentLang(item.title, locale)}>
                          {item.title}
                        </bdi>
                      </h3>
                      {item.returnRequest && (
                        <StoredReturn request={item.returnRequest} />
                      )}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </ReturnForm>
        </div>
      </div>
    </SameUser>
  );
}

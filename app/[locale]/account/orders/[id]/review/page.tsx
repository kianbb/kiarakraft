import { getTranslations } from 'next-intl/server';
import { purchasePage, Thumbnail } from '@/components/checkout/PurchaseSummary';
import { OrderHeader } from '@/components/order/Submission';
import { OrderDate } from '@/components/order/OrderMeta';
import { SameUser } from '@/components/SameUser';
import { buyerOrder, type OrderPageProps } from '@/lib/buyer-order';
import { contentLang } from '@/lib/persian-text';
import { ReviewForm, StoredReview } from './ReviewForm';

export default async function ReviewPage({ params }: OrderPageProps) {
  const { order, locale, userId, receiptPath } = await buyerOrder(
    params,
    'review'
  );
  const t = await getTranslations({ locale, namespace: 'reviews' });
  const { reviews, products } = order;
  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <div className="mx-auto max-w-3xl space-y-6">
          <OrderHeader path={receiptPath} title={t('leaveReview')} />
          {reviews.state === 'expired' && (
            <p className="rounded-panel bg-muted p-4">
              {t('expired')} <OrderDate date={reviews.end} showTime />
            </p>
          )}
          {reviews.state === 'undelivered' && <p>{t('orderNotDelivered')}</p>}
          {reviews.state === 'open' && !order.canReview && (
            <p>{t('allReviewed')}</p>
          )}
          {products.map(({ productId, title, image, review }) => {
            if (!review && reviews.state !== 'open') return null;
            return (
              <section
                key={productId}
                aria-labelledby={`title-${productId}`}
                className="min-w-0 space-y-5 rounded-panel border bg-card p-3 sm:p-6"
              >
                <div className="flex flex-wrap items-center gap-3 border-b pb-4">
                  <Thumbnail small src={image} />
                  <h2
                    id={`title-${productId}`}
                    className="min-w-0 grow basis-40 text-intro font-bold"
                  >
                    <bdi lang={contentLang(title, locale)}>{title}</bdi>
                  </h2>
                </div>
                {review ? (
                  <StoredReview review={review} />
                ) : (
                  <ReviewForm orderId={order.id} productId={productId} />
                )}
              </section>
            );
          })}
        </div>
      </div>
    </SameUser>
  );
}

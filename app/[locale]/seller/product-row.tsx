import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Thumbnail } from '@/components/checkout/PurchaseSummary';
import { ProductStatusBadge } from '@/components/products/ProductStatusBadge';
import { Button } from '@/components/ui/button';
import { displayDigits } from '@/lib/digits';
import { contentLang } from '@/lib/persian-text';
import { GALLERY_REVIEW_REASON, MANUAL_REVIEW } from '@/lib/product-moderation';
import { isPublicProduct } from '@/lib/public-product';
import type { readProducts } from '@/lib/seller-read';
import { formatPrice } from '@/lib/utils';
import { ActionButton } from './seller-actions';

type Product = Awaited<ReturnType<typeof readProducts>>['products'][number];

function guidance(product: Product, verified: boolean) {
  if (product.eligibilityStatus === 'REJECTED') return 'rejectedNextSteps';
  if (product.isTest) return 'testProduct';
  if (!product.active || !verified)
    return verified ? 'inactiveProduct' : 'unverifiedProduct';
  if (product.eligibilityStatus === 'REVIEW') {
    return product.eligibilityReasons === GALLERY_REVIEW_REASON
      ? 'galleryReviewDescription'
      : 'manualReviewDescription';
  }
  if (product.eligibilityStatus === 'PENDING') return 'pendingDescription';
  return isPublicProduct({ ...product, seller: { verified } })
    ? 'approvedNextSteps'
    : 'reviewUnavailable';
}

export function ProductRow({
  product,
  verified,
  compact = false,
}: {
  product: Product;
  verified: boolean;
  compact?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations('seller');
  const title = displayDigits(product.title, locale);
  const { id, eligibilityStatus: status, eligibilityReasons: reason } = product;
  const edit = `/${locale}/seller/products/${encodeURIComponent(id)}/edit`;
  const name = <bdi lang={contentLang(title, locale)}>{title}</bdi>;
  return (
    <article className="flex flex-wrap items-start gap-3 py-5">
      <Thumbnail src={product.images[0]?.url} small={compact} />
      <div className="min-w-0 grow basis-40 space-y-1">
        {compact ? (
          <h3 className="font-bold">
            <Link
              href={edit}
              className="text-primary underline underline-offset-4"
            >
              {name}
            </Link>
          </h3>
        ) : (
          <h2 className="text-intro font-bold">{name}</h2>
        )}
        <div className="flex flex-wrap items-baseline gap-x-4">
          <p className="font-semibold">
            {formatPrice(product.priceToman, locale)}
          </p>
          <p
            className={product.stock ? 'text-muted-foreground' : 'text-warning'}
          >
            {t('stockCount', { count: product.stock })}
          </p>
        </div>
      </div>
      {!compact && (
        <>
          <div className="min-w-0 grow basis-60">
            <ProductStatusBadge
              id={id}
              status={status}
              reason={
                reason === MANUAL_REVIEW || reason === GALLERY_REVIEW_REASON
                  ? null
                  : reason
              }
              description={t(guidance(product, verified))}
            />
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link href={edit}>{t('edit')}</Link>
            </Button>
            {isPublicProduct({ ...product, seller: { verified } }) && (
              <Button asChild variant="outline">
                <Link
                  href={`/${locale}/product/${encodeURIComponent(product.slug)}`}
                >
                  {t('view')}
                </Link>
              </Button>
            )}
            <ActionButton action="delete" id={id} title={title} />
          </div>
        </>
      )}
    </article>
  );
}

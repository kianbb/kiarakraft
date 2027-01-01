import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { auth } from '@/lib/auth';
import {
  GALLERY_REVIEW_REASON,
  MODERATION_PAGE_SIZE,
  moderationPageNumber,
  reviewPageQuery,
  reviewTags,
} from '@/lib/product-moderation';
import { prisma } from '@/lib/prisma';
import { Button } from '@/components/ui/button';
import { ProductFacts } from '@/components/products/ProductFacts';
import { reviewProduct } from './actions';

export default async function ProductModerationPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string; notice?: string }>;
}) {
  const session = await auth();
  const { locale } = await params;
  if (session?.user?.role !== 'ADMIN') redirect(`/${locale}`);

  const query = await searchParams;
  const page = moderationPageNumber(query.page);
  const [t, categories, entries] = await Promise.all([
    getTranslations({ locale, namespace: 'admin' }),
    getTranslations({ locale, namespace: 'categories' }),
    // Keep facts, gallery and submitted revision on the same snapshot.
    prisma.$transaction(tx => tx.product.findMany(reviewPageQuery(page)), {
      isolationLevel: 'RepeatableRead',
    }),
  ]);
  const products = entries.slice(0, MODERATION_PAGE_SIZE);
  const pageUrl = (number: number) =>
    `/${locale}/admin/moderation?page=${number}`;
  const submitDecision = reviewProduct.bind(null, locale);

  return (
    <div className="container mx-auto space-y-6 px-4 py-8">
      <h1 className="text-3xl font-bold wrap-anywhere">
        {t('productModeration')}
      </h1>
      {query.notice === 'changed' && (
        <p role="alert">{t('moderationChanged')}</p>
      )}
      {query.notice === 'invalid' && (
        <p role="alert">{t('moderationInvalid')}</p>
      )}
      {query.notice === 'rejected' && (
        <p role="status">{t('moderationRejected')}</p>
      )}
      {products.length === 0 ? (
        <p>{t('noProductsForModeration')}</p>
      ) : (
        <div className="space-y-4">
          {products.map(product => {
            const tags = reviewTags(product.tags);
            const category = product.category;
            const fields = (
              <>
                <input type="hidden" name="productId" value={product.id} />
                <input type="hidden" name="revision" value={product.revision} />
                <input type="hidden" name="page" value={page} />
              </>
            );
            return (
              <article
                key={product.id}
                className="space-y-4 rounded-lg border p-4 wrap-anywhere"
              >
                <h2 className="text-xl font-semibold">{product.title}</h2>
                {product.eligibilityReasons === GALLERY_REVIEW_REASON && (
                  <p>{t('galleryReviewReason')}</p>
                )}
                {product.images.length > 0 && (
                  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {product.images.map(image => (
                      <li
                        key={image.id}
                        className="relative aspect-square overflow-hidden rounded"
                      >
                        <Image
                          src={image.url}
                          alt={image.alt || product.title}
                          fill
                          sizes="(min-width: 640px) 25vw, 50vw"
                          className="object-contain"
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <p className="whitespace-pre-wrap">{product.description}</p>
                <ProductFacts
                  attributes={product.attributes}
                  locale={locale}
                  heading="h3"
                />
                <dl className="space-y-2">
                  <div>
                    <dt className="font-semibold">{t('reviewCategory')}</dt>
                    <dd>
                      <bdi>
                        {category
                          ? categories.has(category.slug)
                            ? categories(category.slug)
                            : category.name
                          : t('reviewNone')}
                      </bdi>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">{t('reviewTags')}</dt>
                    <dd>
                      {tags.length ? (
                        <ul role="list" className="flex flex-wrap gap-2">
                          {tags.map((tag, index) => (
                            <li
                              key={index}
                              className="rounded-control bg-muted px-2"
                            >
                              <bdi>{tag}</bdi>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        t('reviewNone')
                      )}
                    </dd>
                  </div>
                </dl>
                <form action={submitDecision}>
                  {fields}
                  <input type="hidden" name="decision" value="approve" />
                  <Button
                    type="submit"
                    className="h-auto min-h-10 max-w-full whitespace-normal"
                  >
                    {t('approve')}
                  </Button>
                </form>
                <form action={submitDecision} className="space-y-2">
                  {fields}
                  <input type="hidden" name="decision" value="reject" />
                  <label className="block" htmlFor={`reason-${product.id}`}>
                    {t('moderationReason')}
                  </label>
                  <textarea
                    id={`reason-${product.id}`}
                    name="reason"
                    required
                    maxLength={1000}
                    className="block w-full rounded-md border border-input bg-background p-2"
                  />
                  <Button
                    type="submit"
                    variant="destructive"
                    className="h-auto min-h-10 max-w-full whitespace-normal"
                  >
                    {t('reject')}
                  </Button>
                </form>
              </article>
            );
          })}
        </div>
      )}
      {(page > 1 || entries.length > MODERATION_PAGE_SIZE) && (
        <nav
          aria-label={t('productModeration')}
          className="flex flex-wrap gap-2"
        >
          {page > 1 && (
            <Button asChild variant="outline">
              <Link href={pageUrl(page - 1)}>{t('previous')}</Link>
            </Button>
          )}
          {entries.length > MODERATION_PAGE_SIZE && (
            <Button asChild variant="outline">
              <Link href={pageUrl(page + 1)}>{t('next')}</Link>
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}

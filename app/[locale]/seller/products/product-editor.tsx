import { getTranslations } from 'next-intl/server';
import { ArrowLeft } from 'lucide-react';
import { SameUser } from '@/components/SameUser';
import { purchasePage } from '@/components/checkout/PurchaseSummary';
import { hasTagSeparator, productFacts } from '@/lib/product-fields';
import { listingTags } from '@/lib/product-input';
import { displayDigits } from '@/lib/digits';
import { textLink } from '../list';
import { readSellerPage, type SellerPageProps } from '../read-page';
import { LoadError } from '../seller-actions';
import { ProductForm } from './product-form';

export async function ProductEditor({
  params,
  id,
}: {
  params: SellerPageProps['params'];
  id?: string;
}) {
  const path = id
    ? '/products/' + encodeURIComponent(id) + '/edit'
    : '/products/new';
  const { locale, home, userId, data } = await readSellerPage(
    params,
    path,
    async (tx, sellerId) => {
      const product = id
        ? await tx.product.findFirst({
            where: { id, sellerId },
            select: {
              id: true,
              title: true,
              description: true,
              attributes: { select: { key: true, value: true } },
              tags: true,
              category: { select: { slug: true } },
              priceToman: true,
              stock: true,
              eligibilityStatus: true,
              images: {
                select: { id: true, url: true, alt: true },
                orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
              },
            },
          })
        : null;
      if (id && !product) return null;
      const categories = await tx.category.findMany({
        select: { slug: true, name: true },
        orderBy: { slug: 'asc' },
      });
      return { product, categories };
    }
  );
  const t = await getTranslations('seller');
  const category = await getTranslations('categories');
  const product = data?.result?.product;
  const tags = listingTags(product?.tags ?? null, locale);
  const number = (value?: number) =>
    displayDigits(value?.toString() ?? '', locale);

  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <div className="mx-auto max-w-3xl space-y-6">
          <header className="space-y-3">
            <a className={textLink} href={home + '/products'}>
              <ArrowLeft
                aria-hidden="true"
                className="size-5 shrink-0 rtl:rotate-180"
              />
              {t('backToProducts')}
            </a>
            <h1 className="text-section font-extrabold">
              {t(id ? 'editProduct' : 'addProduct')}
            </h1>
          </header>
          {!data ? (
            <LoadError />
          ) : !data.result ? (
            <p>{t('productMissing')}</p>
          ) : (
            <ProductForm
              key={JSON.stringify([userId, id])}
              userId={userId}
              commaTags={tags.filter(hasTagSeparator)}
              id={id}
              approved={product?.eligibilityStatus === 'APPROVED'}
              categories={data.result.categories.map(({ slug, name }) => ({
                slug,
                label: category.has(slug) ? category(slug) : name,
              }))}
              images={product?.images ?? []}
              initial={{
                ...productFacts(product?.attributes ?? []),
                title: product?.title ?? '',
                description: product?.description ?? '',
                category: product?.category?.slug ?? '',
                price: number(product?.priceToman),
                stock: number(product?.stock),
                tags: tags
                  .filter(tag => !hasTagSeparator(tag))
                  .join(locale === 'fa' ? '، ' : ', '),
              }}
            />
          )}
        </div>
      </div>
    </SameUser>
  );
}

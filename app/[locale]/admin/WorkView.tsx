'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/checkout/PurchasePage';
import { purchasePage, Thumbnail } from '@/components/checkout/PurchaseSummary';
import { OrderDate } from '@/components/order/OrderMeta';
import { displayDigits, displayOrderNumber } from '@/lib/digits';
import { contentLang, factLang } from '@/lib/persian-text';
import { productFacts, factNames } from '@/lib/product-fields';
import { formatPrice } from '@/lib/utils';
import type { Work } from '@/lib/operator-work';
import {
  createDocumentReviewLoader,
  documentReviewForSeller,
  emptyDocumentReview,
} from '@/lib/seller-document-review';
import { makerVersion, useDecisions } from './Decisions';

const link =
  'inline-flex min-h-control max-w-full items-center font-semibold text-primary underline underline-offset-4';
const panel = 'space-y-4 rounded-panel border bg-card p-4 sm:p-6';
const heading = 'text-intro font-bold';

export function ReadFailure() {
  const t = useTranslations('admin');
  return (
    <div className={purchasePage}>
      <Notice>
        <p>{t('loadFailed')}</p>
        <Button
          variant="outline"
          className="max-w-full"
          onClick={() => window.location.reload()}
        >
          {t('retry')}
        </Button>
      </Notice>
    </div>
  );
}

function useDocumentList(id: string) {
  const t = useTranslations('admin');
  const format = new Intl.NumberFormat(useLocale());
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState(() => emptyDocumentReview(id, true));
  useEffect(() => {
    const loader = createDocumentReviewLoader(
      (input, options) =>
        fetch(input, {
          ...options,
          signal: AbortSignal.any([
            ...(options?.signal ? [options.signal] : []),
            AbortSignal.timeout(10_000),
          ]),
        }),
      setState
    );
    loader.select(id, true);
    return () => loader.dispose();
  }, [id, attempt]);
  const { loading, unavailable, documents, legacyReconciliationRequired } =
    documentReviewForSeller(id, state);
  const content = (
    <section className="space-y-2">
      <h2 className={heading}>{t('documents')}</h2>
      {loading ? (
        <p role="status">{t('loading')}</p>
      ) : unavailable ? (
        <Notice>
          <p>{t('documentsUnavailable')}</p>
          <Button
            variant="outline"
            className="max-w-full"
            onClick={() => setAttempt(attempt + 1)}
          >
            {t('retry')}
          </Button>
        </Notice>
      ) : (
        <>
          {documents.length ? (
            <ul role="list">
              {documents.map((doc, i) => (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center gap-x-3"
                >
                  {doc.available && doc.downloadPath ? (
                    <a
                      download
                      href={doc.downloadPath}
                      referrerPolicy="no-referrer"
                      rel="noreferrer"
                      className={link}
                    >
                      {t('documentLabel', { number: format.format(i + 1) })}
                    </a>
                  ) : (
                    <span>{t('documentUnavailable')}</span>
                  )}
                  <span className="text-caption text-muted-foreground">
                    {t('fileSize', { size: Math.ceil(doc.bytes / 1024) })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            !legacyReconciliationRequired && <p>{t('noDocuments')}</p>
          )}
          {legacyReconciliationRequired && (
            <p>{t('documentsReconciliationRequired')}</p>
          )}
        </>
      )}
    </section>
  );
  return { content, ready: !loading && !unavailable };
}

function Original({ text }: { text: string }) {
  const locale = useLocale();
  return (
    <p
      dir="auto"
      lang={contentLang(text, locale)}
      className="whitespace-pre-wrap"
    >
      {text}
    </p>
  );
}

function Maker({
  maker,
  children,
}: {
  maker: Extract<Work, { queue: 'maker' }>;
  children: (ready: boolean) => React.ReactNode;
}) {
  const documents = useDocumentList(maker.id);
  const t = useTranslations('admin');
  const locale = useLocale();
  const fields = [
    ['displayName', maker.displayName],
    ['name', maker.user.name],
    ['email', maker.user.email],
    ['phone', maker.phone],
    [
      'location',
      [maker.region, maker.province, maker.city, maker.address]
        .filter(Boolean)
        .join(' · '),
    ],
    ['website', maker.website],
    ['bio', maker.bio],
  ] as const;
  return (
    <>
      <h1 className="text-section font-extrabold">
        <bdi>{maker.shopName}</bdi>
      </h1>
      <p className="font-semibold">
        <span>{t('makerStatus.' + maker.status)}</span> ·{' '}
        <OrderDate
          date={
            new Date(maker.verifiedAt ?? maker.refusedAt ?? maker.createdAt)
          }
        />
      </p>
      <dl className="divide-y">
        {fields.map(
          ([key, value]) =>
            value && (
              <div key={key} className="flex flex-wrap gap-x-4 py-2">
                <dt className="basis-44 font-semibold">{t(key)}</dt>
                <dd className="min-w-0 grow basis-52">
                  {key === 'bio' ? (
                    <Original text={value} />
                  ) : (
                    <bdi lang={contentLang(value, locale)}>
                      {key === 'phone' || key === 'location'
                        ? displayDigits(value, locale)
                        : value}
                    </bdi>
                  )}
                </dd>
              </div>
            )
        )}
      </dl>
      {documents.content}
      {maker.verificationNotes && (
        <section>
          <h2 className={heading}>{t('earlierNote')}</h2>
          <Original text={maker.verificationNotes} />
        </section>
      )}
      {maker.hasQueuedProducts ? (
        <Link href={`/${locale}/admin/moderation`} className={link}>
          {t('waitingProducts', { count: maker._count.products })}
        </Link>
      ) : (
        <p>{t('waitingProducts', { count: maker._count.products })}</p>
      )}
      {children(documents.ready)}
    </>
  );
}

function Listing({
  row,
}: {
  row: Extract<Work, { queue: 'moderation' }>['rows'][number];
}) {
  const t = useTranslations('admin');
  const categories = useTranslations('categories');
  const labels = useTranslations('productFacts');
  const locale = useLocale();
  const facts = productFacts(row.attributes);
  const category = row.category;
  return (
    <>
      <h2 className={heading}>
        <bdi>{row.title}</bdi>
      </h2>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <bdi>{row.seller.displayName}</bdi>
        <strong>{formatPrice(row.priceToman, locale)}</strong>
        <span>{t('stock', { count: row.stock })}</span>
      </div>
      {row.galleryChanged && <p>{t('galleryReviewReason')}</p>}
      {row.images.length > 0 && (
        <ul role="list" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {row.images.map(image => (
            <li
              key={image.id}
              className="relative aspect-square overflow-hidden rounded-control bg-muted"
            >
              <Image
                src={image.url}
                alt={image.alt || row.title}
                fill
                sizes="(min-width: 640px) 25vw, 50vw"
                className="object-contain"
              />
            </li>
          ))}
        </ul>
      )}
      <Original text={row.description} />
      {Object.keys(facts).length > 0 && (
        <>
          <h3 className={heading}>{labels('heading')}</h3>
          <dl className="space-y-2">
            {factNames.map(name => {
              const value = facts[name];
              return (
                value && (
                  <div key={name}>
                    <dt className="font-semibold">{labels(name)}</dt>
                    <dd
                      dir="auto"
                      lang={factLang(value, locale)}
                      className="whitespace-pre-wrap"
                    >
                      {value}
                    </dd>
                  </div>
                )
              );
            })}
          </dl>
        </>
      )}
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
          <dd className="flex flex-wrap gap-2">
            {row.tags.length
              ? row.tags.map((tag, i) => (
                  <bdi key={i} className="rounded-control bg-muted px-2">
                    {tag}
                  </bdi>
                ))
              : t('reviewNone')}
          </dd>
        </div>
      </dl>
    </>
  );
}

export function WorkView({ initial }: { initial: Work }) {
  const { work, notice, controls } = useDecisions(initial);
  const locale = useLocale();
  const t = useTranslations('admin');
  const reviews = useTranslations('reviews');
  const orders = useTranslations('orders');
  const search = useTranslations('operatorOrders');
  const number = new Intl.NumberFormat(locale);
  const root = '/' + locale + '/admin/';
  if (!work || work.queue === 'maker')
    return (
      <div className={purchasePage}>
        <Link className={link} href={root + 'sellers'}>
          {t('backToMakers')}
        </Link>
        {notice}
        {work && (
          <article className={panel}>
            <Maker maker={work} key={work.id + ':' + makerVersion(work)}>
              {ready =>
                !work.verified &&
                controls(
                  {
                    kind: 'maker',
                    id: work.id,
                    updatedAt: work.updatedAt,
                    user: work.user,
                    status: work.status,
                    label: work.shopName,
                  },
                  ready
                )
              }
            </Maker>
          </article>
        )}
      </div>
    );
  const { queue, status, q, current, last, filters } = work;
  const path = root + queue;
  function href(tab: string, page = 1) {
    const params = new URLSearchParams();
    if (queue !== 'moderation') params.set('status', tab);
    if (q) params.set('q', q);
    if (page > 1) params.set('page', String(page));
    return path + (params.size ? '?' + params : '');
  }
  return (
    <div className={purchasePage}>
      <header className="mb-5 space-y-3">
        <h1 className="text-section font-extrabold">
          {t(queue === 'moderation' ? 'productModeration' : queue)}
        </h1>
        {queue === 'sellers' && (
          <form
            role="search"
            method="get"
            action={path}
            className="flex flex-wrap items-end gap-3"
          >
            <input type="hidden" name="status" value={status} />
            <label className="min-w-0 grow basis-64 space-y-1">
              <span className="block font-semibold">{t('searchSellers')}</span>
              <Input name="q" dir="auto" type="search" defaultValue={q} />
            </label>
            <Button className="max-w-full" type="submit">
              {search('search')}
            </Button>
            {q && (
              <Link className={link} href={path + '?status=' + status}>
                {search('clear')}
              </Link>
            )}
          </form>
        )}
        {queue === 'moderation' ? (
          <p>{t('waitingProducts', { count: filters[0].count })}</p>
        ) : (
          <nav aria-label={t('filter')} className="flex flex-wrap gap-2">
            {filters.map(({ tab, count }) => (
              <Link
                key={tab}
                href={href(tab)}
                prefetch={false}
                aria-current={status === tab ? 'page' : undefined}
                className={`inline-flex min-h-control max-w-full flex-wrap items-center gap-x-2 rounded-control border px-3 py-2 font-semibold ${status === tab ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card hover:bg-muted'}`}
              >
                {t(`${queue === 'sellers' ? 'maker' : queue}Status.${tab}`)}{' '}
                <span>{number.format(count)}</span>
              </Link>
            ))}
          </nav>
        )}
      </header>
      {notice}
      <div className="space-y-5">
        {work.rows.length === 0 && (
          <p className="rounded-panel bg-muted p-5 text-center">
            {q && filters.some(filter => filter.count > 0) ? (
              <Link className={link} href={href('ALL')}>
                {search('allResults')}
              </Link>
            ) : (
              t(queue === 'moderation' ? 'noProductsForModeration' : 'empty')
            )}
          </p>
        )}
        {work.queue === 'sellers' && (
          <ul role="list" className="divide-y rounded-panel border bg-card">
            {work.rows.map(row => (
              <li key={row.id}>
                <Link
                  href={path + '/' + encodeURIComponent(row.id)}
                  prefetch={false}
                  className="grid gap-2 rounded-panel p-4 hover:bg-muted sm:grid-cols-2 lg:grid-cols-3"
                >
                  <div>
                    <h2 className="font-bold text-primary underline underline-offset-4">
                      <bdi>{row.shopName}</bdi>
                    </h2>
                    <bdi>{row.displayName}</bdi>
                  </div>
                  <div>
                    <bdi>{row.user.name}</bdi>
                    <p>
                      <bdi>{row.user.email}</bdi>
                    </p>
                  </div>
                  <div>
                    {t('makerStatus.' + row.status)}
                    <p className="text-caption text-muted-foreground">
                      <OrderDate date={new Date(row.createdAt)} />
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {work.queue === 'moderation' &&
          work.rows.map(row => (
            <article key={row.id} className={panel}>
              <Listing row={row} />
              {controls({
                kind: 'moderation',
                id: row.id,
                revision: row.revision,
                label: row.title,
              })}
            </article>
          ))}
        {work.queue === 'reviews' &&
          work.rows.map(row => (
            <article key={row.id} className={panel}>
              <div className="flex flex-wrap items-center gap-3">
                <Thumbnail small src={row.image} />
                <div className="min-w-0 grow basis-48">
                  <h2 className={heading}>
                    <bdi>{row.productTitle}</bdi>
                  </h2>
                  <bdi>{row.user.name}</bdi>{' '}
                  <OrderDate date={new Date(row.createdAt)} />
                </div>
              </div>
              <p className="flex flex-wrap gap-x-3">
                <span aria-hidden="true" className="text-primary">
                  {'★'.repeat(Math.min(5, Math.max(0, row.rating)))}
                </span>
                {reviews('score', {
                  rating: row.rating,
                  word: reviews('rating' + row.rating),
                })}
              </p>
              {row.title && (
                <div className="font-bold">
                  <Original text={row.title} />
                </div>
              )}
              {row.body && <Original text={row.body} />}
              {controls({ kind: 'reviews', ...row })}
            </article>
          ))}
        {work.queue === 'returns' &&
          work.rows.map(row => (
            <article key={row.id} className={panel}>
              <div className="flex flex-wrap items-center gap-3">
                <Thumbnail small src={row.image} />
                <div className="min-w-0 grow basis-48">
                  <h2 className={heading}>
                    {number.format(row.quantity)} ×{' '}
                    <bdi>{row.productTitle}</bdi>
                  </h2>
                  <Link
                    className={link + ' flex-wrap gap-x-2'}
                    href={root + 'orders/' + encodeURIComponent(row.orderId)}
                  >
                    {orders('orderNumber')}{' '}
                    <bdi dir="ltr">
                      {displayOrderNumber(row.orderId, locale)}
                    </bdi>
                  </Link>
                </div>
              </div>
              <p>
                <bdi>{row.user.name || row.user.email}</bdi> ·{' '}
                <OrderDate date={new Date(row.createdAt)} />
              </p>
              {row.reason && <Original text={row.reason} />}
              {row.status === 'RECEIVED' && (
                <p className="font-bold text-warning">{t('outside')}</p>
              )}
              {controls({ kind: 'returns', ...row })}
            </article>
          ))}
      </div>
      {last > 1 && (
        <nav
          aria-label={
            queue === 'moderation' ? t('productModeration') : t('pagination')
          }
          className="mt-6 flex flex-wrap items-center gap-4"
        >
          {current > 1 && (
            <Link className={link} href={href(status, current - 1)}>
              {t('previous')}
            </Link>
          )}
          <p>{orders('pageOf', { current, last })}</p>
          {current < last && (
            <Link className={link} href={href(status, current + 1)}>
              {t('next')}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

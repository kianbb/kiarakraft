'use client';

import { useEffect, useState, type FocusEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/checkout/PurchasePage';
import { Input } from '@/components/ui/input';
import {
  EXPLORE_SORTS,
  exploreHref,
  parseExplorePrice,
  type ExploreParams,
  type ExploreSort,
} from '@/lib/explore-params';

export function SearchError() {
  const t = useTranslations('explore');
  const cart = useTranslations('cart');
  return (
    <Notice>
      <p>{t('loadFailed')}</p>
      <Button
        className="max-w-full"
        variant="outline"
        onClick={() => window.location.reload()}
      >
        {cart('retry')}
      </Button>
    </Notice>
  );
}

const sortLabels = {
  relevance: 'relevance',
  newest: 'newest',
  oldest: 'oldest',
  price_asc: 'priceLowToHigh',
  price_desc: 'priceHighToLow',
} as const;

export function ExploreFilters({
  filters,
  locale,
}: {
  filters: ExploreParams;
  locale: string;
}) {
  const router = useRouter();
  // Remount with the applied server values. The browser URL can change
  // before those arrive, and distinct history entries can parse identically.
  const address = exploreHref(locale, filters, { page: filters.page });
  const [historyEntry, setHistoryEntry] = useState(0);
  useEffect(() => {
    const reset = () => setHistoryEntry(entry => entry + 1);
    window.addEventListener('popstate', reset);
    return () => window.removeEventListener('popstate', reset);
  }, []);
  const t = useTranslations('explore.filters');
  const [open, setOpen] = useState(false);
  const sort = filters.sort ?? (filters.q ? 'relevance' : 'newest');
  const activeCount =
    Number(filters.minPrice !== undefined) +
    Number(filters.maxPrice !== undefined) +
    Number(Boolean(filters.verified));

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-panel border bg-muted p-3 sm:p-4">
      <div className="min-w-0 max-w-full grow basis-36 lg:grow-0">
        <label
          htmlFor="explore-sort"
          className="mb-1 block text-caption font-semibold"
        >
          {t('sortBy')}
        </label>
        <select
          id="explore-sort"
          className="min-h-control w-full rounded-control border border-input bg-background px-2 py-1 text-reading"
          value={sort}
          onChange={event =>
            router.push(
              exploreHref(locale, filters, {
                sort: event.target.value as ExploreSort,
              })
            )
          }
        >
          {EXPLORE_SORTS.filter(
            option => option !== 'relevance' || filters.q || sort === option
          ).map(option => (
            <option key={option} value={option}>
              {t(sortLabels[option])}
            </option>
          ))}
        </select>
      </div>

      <Button
        variant="outline"
        size="sm"
        type="button"
        aria-controls="explore-price-filters"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="max-w-full gap-2 lg:hidden"
      >
        <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 wrap-anywhere">
          {activeCount ? t('active', { count: activeCount }) : t('label')}
        </span>
      </Button>

      <div
        id="explore-price-filters"
        className={`${open ? 'block' : 'hidden'} w-full min-w-0 lg:block lg:w-auto lg:flex-1`}
      >
        <PriceFilters
          key={`${historyEntry}:${address}`}
          filters={filters}
          locale={locale}
        />
      </div>
    </div>
  );
}

function PriceFilters({
  filters,
  locale,
}: {
  filters: ExploreParams;
  locale: string;
}) {
  const t = useTranslations('explore');
  const format = useFormatter();
  const router = useRouter();
  const [error, setError] = useState<{
    message: string;
    minInvalid: boolean;
    maxInvalid: boolean;
  }>();

  const priceText = (value?: number) =>
    value === undefined ? '' : format.number(value);

  function formatPriceInput(event: FocusEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const value = parseExplorePrice(input.value);
    if (value !== null) input.value = priceText(value);
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const from = String(data.get('minPrice') ?? '').trim();
    const to = String(data.get('maxPrice') ?? '').trim();
    const minPrice = parseExplorePrice(from);
    const maxPrice = parseExplorePrice(to);
    const minInvalid = Boolean(from) && minPrice === null;
    const maxInvalid = Boolean(to) && maxPrice === null;

    if (minInvalid || maxInvalid) {
      setError({ message: t('filters.invalidPrice'), minInvalid, maxInvalid });
      return;
    }
    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
      setError({
        message: t('filters.invalidRange'),
        minInvalid: true,
        maxInvalid: true,
      });
      return;
    }

    setError(undefined);
    (form.elements.namedItem('minPrice') as HTMLInputElement).value = priceText(
      minPrice ?? undefined
    );
    (form.elements.namedItem('maxPrice') as HTMLInputElement).value = priceText(
      maxPrice ?? undefined
    );
    router.push(
      exploreHref(locale, filters, {
        minPrice: minPrice ?? undefined,
        maxPrice: maxPrice ?? undefined,
        verified: data.has('verified'),
      })
    );
  }

  return (
    <form action={`/${locale}/explore`} onSubmit={apply} autoComplete="off">
      {filters.q && <input type="hidden" name="q" value={filters.q} />}
      {filters.category && (
        <input type="hidden" name="category" value={filters.category} />
      )}
      {filters.sort && <input type="hidden" name="sort" value={filters.sort} />}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        {(
          [
            { name: 'minPrice', invalid: error?.minInvalid },
            { name: 'maxPrice', invalid: error?.maxInvalid },
          ] as const
        ).map(({ name, invalid }) => (
          <div key={name} className="min-w-0 grow basis-32 lg:max-w-40">
            <label
              htmlFor={`explore-${name}`}
              className="mb-1 block text-caption font-semibold"
            >
              {t(`filters.${name}`)}
            </label>
            <Input
              id={`explore-${name}`}
              name={name}
              type="text"
              inputMode="numeric"
              defaultValue={priceText(filters[name])}
              className="py-1"
              onBlur={formatPriceInput}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? 'explore-price-error' : undefined}
            />
          </div>
        ))}
        <label className="inline-flex min-h-control min-w-0 items-center gap-2 text-caption font-medium wrap-anywhere">
          <input
            name="verified"
            type="checkbox"
            value="true"
            defaultChecked={filters.verified}
            className="size-5 shrink-0 accent-primary"
          />
          {t('filters.verifiedOnly')}
        </label>
        <Button type="submit" size="sm" className="max-w-full">
          {t('apply')}
        </Button>
      </div>
      <div role="alert" className="text-caption text-destructive">
        {error && (
          <p id="explore-price-error" className="mt-2">
            {error.message}
          </p>
        )}
      </div>
    </form>
  );
}

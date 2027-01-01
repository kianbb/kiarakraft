'use client';

import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { useSession } from 'next-auth/react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Check, ImageOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { CartLine } from '@/lib/cart';
import { formatPrice } from '@/lib/utils';

export const purchaseGrid =
  'grid items-start gap-8 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-11';
export const summaryPanel =
  'min-w-0 space-y-5 rounded-panel bg-muted p-4 sm:p-6';

export function Notice({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="space-y-2 rounded-panel bg-warning-surface p-4 text-warning wrap-anywhere"
    >
      {children}
    </div>
  );
}

export function Thumbnail({
  src,
  small,
}: {
  src?: string | null;
  small?: boolean;
}) {
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-control bg-secondary text-muted-foreground ${small ? 'size-14' : 'size-20 sm:size-28'}`}
    >
      {src ? (
        <Image
          src={src}
          fill
          sizes={small ? '112px' : '224px'}
          alt=""
          className="object-cover"
        />
      ) : (
        <ImageOff aria-hidden="true" className="size-5" />
      )}
    </span>
  );
}

export function Totals({
  subtotal,
  shipping,
}: {
  subtotal: number;
  shipping?: number | null;
}) {
  const locale = useLocale();
  const t = useTranslations('checkout');
  const cart = useTranslations('cart');
  return (
    <dl className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <dt>{t('subtotal')}</dt>
        <dd className="font-bold">{formatPrice(subtotal, locale)}</dd>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-muted-foreground">
        <dt>{t('shipping')}</dt>
        <dd>
          {shipping === undefined
            ? cart('calculateAtCheckout')
            : shipping === null
              ? t('notChosen')
              : shipping === 0
                ? t('free')
                : formatPrice(shipping, locale)}
        </dd>
      </div>
      {shipping != null && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-3 text-intro font-bold">
          <dt>{t('total')}</dt>
          <dd>{formatPrice(subtotal + shipping, locale)}</dd>
        </div>
      )}
    </dl>
  );
}

export const stepTitles = [
  'shippingAddress',
  'shippingMethod',
  'paymentReview',
] as const;

export function CheckoutSteps({
  step,
  goTo,
  placing,
}: {
  step: number;
  goTo?: (step: number) => void;
  placing?: boolean;
}) {
  const format = useFormatter();
  const t = useTranslations('checkout');
  return (
    <div className="@container mb-7">
      <ol
        role="list"
        aria-label={t('progress')}
        className="grid gap-2 text-caption font-semibold @min-[17rem]:grid-cols-3"
      >
        {stepTitles.map((key, index) => {
          const label = t(key);
          const number = index + 1;
          const done = number < step;
          const current = number === step;
          const content = (
            <>
              <span
                aria-hidden="true"
                className={`grid size-8 shrink-0 place-items-center rounded-full ${current ? 'bg-primary text-primary-foreground' : done ? 'bg-success-surface text-success' : 'bg-muted text-muted-foreground'}`}
              >
                {done ? <Check className="size-4" /> : format.number(number)}
              </span>
              <span className="min-w-0">{label}</span>
            </>
          );
          const style =
            'flex min-h-control w-full items-center gap-2 text-start @min-[17rem]:flex-col @min-[17rem]:text-center @lg:flex-row @lg:text-start';
          return (
            <li
              key={number}
              aria-current={current ? 'step' : undefined}
              className={`min-w-0 border-b-2 pb-2 ${current ? 'border-primary text-primary' : 'text-muted-foreground'}`}
            >
              {done ? (
                <button
                  className={`${style} text-primary underline underline-offset-4`}
                  disabled={placing}
                  onClick={() => goTo?.(number)}
                >
                  {content}
                </button>
              ) : (
                <span className={style}>{content}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function AddressSkeleton() {
  return (
    <>
      <Skeleton className="h-48" />
      <Skeleton className="mt-4 h-control w-1/2" />
      <Skeleton className="ms-auto mt-6 h-control w-1/3" />
    </>
  );
}

type PageProps = {
  page: 'cart' | 'checkout';
  content: ComponentType<{ initialLines: CartLine[] }>;
};

function Loading({ page }: Pick<PageProps, 'page'>) {
  const t = useTranslations('common');
  return (
    <div role="status">
      <span className="sr-only">{t('loading')}</span>
      {page === 'checkout' && <CheckoutSteps step={1} />}
      <div className={purchaseGrid}>
        <div className="space-y-4">
          {page === 'cart' ? (
            [0, 1].map(id => (
              <div
                key={id}
                className="flex flex-wrap items-start gap-4 border-b py-5"
              >
                <Skeleton className="size-20 shrink-0 sm:size-28" />
                <div className="grow basis-36 space-y-3">
                  <Skeleton className="h-6 w-4/5" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="hidden h-control w-2/3 sm:block" />
                </div>
                <Skeleton className="h-control w-full sm:hidden" />
              </div>
            ))
          ) : (
            <>
              <Skeleton className="h-8 w-1/2" />
              <div>
                <AddressSkeleton />
              </div>
            </>
          )}
        </div>
        <div className={summaryPanel}>
          <Skeleton className="h-7 w-2/3" />
          {page === 'checkout' && <Skeleton className="h-16" />}
          <Skeleton className="h-5" />
          <Skeleton className="h-5" />
          {page === 'cart' && <Skeleton className="h-control" />}
        </div>
      </div>
    </div>
  );
}

// These promises survive client navigation, but contain no cart data.
// A read that overlaps a new edit must be repeated after that edit commits.
const cartWrites = new Set<Promise<void>>();
let writeVersion = 0;

export async function trackCartWrite(write: Promise<void>) {
  writeVersion++;
  cartWrites.add(write);
  try {
    await write;
  } finally {
    cartWrites.delete(write);
  }
}

export async function readCart(
  locale: string,
  signal: AbortSignal
): Promise<CartLine[]> {
  for (;;) {
    while (cartWrites.size) await Promise.allSettled(cartWrites);
    signal.throwIfAborted();
    const version = writeVersion;
    const response = await fetch(`/api/cart?locale=${locale}`, {
      signal,
      cache: 'no-store',
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error();
    if (version === writeVersion) return data;
  }
}

function LoadCart({ page, content: Content }: PageProps) {
  const locale = useLocale();
  const t = useTranslations('cart');
  const [lines, setLines] = useState<CartLine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const data = await readCart(locale, signal);
        if (!signal.aborted) setLines(data);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, locale]);

  if (failed)
    return (
      <Notice>
        <p>{t('loadFailed')}</p>
        <Button
          variant="outline"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          {t('retry')}
        </Button>
      </Notice>
    );
  return lines ? <Content initialLines={lines} /> : <Loading page={page} />;
}

export function PurchasePage({ page, content }: PageProps) {
  const { data, status } = useSession();
  const buyer = data?.user?.id;
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations(page);
  useEffect(() => {
    if (status !== 'loading' && !buyer) router.replace(`/${locale}/auth/login`);
  }, [buyer, locale, router, status]);
  return (
    <div className="mx-auto min-h-screen max-w-page px-gutter py-7 text-reading wrap-anywhere lg:py-10">
      <h1 className="mb-6 text-section font-extrabold lg:mb-8">{t('title')}</h1>
      {buyer ? (
        <LoadCart key={`${buyer}-${locale}`} page={page} content={content} />
      ) : (
        <Loading page={page} />
      )}
    </div>
  );
}

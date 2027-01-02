'use client';

import {
  Activity,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { useConfirmedUser } from '@/components/SameUser';
import { loginHref } from '@/lib/cart-login';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { CartLine } from '@/lib/cart';
import { purchaseGrid, purchasePage, summaryPanel } from './PurchaseSummary';

export {
  purchaseGrid,
  summaryPanel,
  Thumbnail,
  Totals,
} from './PurchaseSummary';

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
  const checkout = useTranslations('checkout');
  const [cart, setCart] = useState<{ lines: CartLine[]; revision: number }>();
  const [changed, setChanged] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Activity restarts this read on recovery. Cart owns a local working copy,
  // but checkout must keep its reviewed items, address draft and order lock.
  const receive = useEffectEvent((lines: CartLine[]) => {
    setFailed(false);
    if (cart && page === 'checkout') {
      setChanged(JSON.stringify(cart.lines) !== JSON.stringify(lines));
    } else {
      setCart({ lines, revision: (cart?.revision ?? 0) + 1 });
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const data = await readCart(locale, signal);
        if (!signal.aborted) receive(data);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, locale]);

  return (
    <>
      {failed && (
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
      )}
      {changed && (
        <p role="status" className="mb-4 text-warning">
          {checkout('cartUpdatedElsewhere')}{' '}
          <Link href={`/${locale}/cart`} className="underline">
            {checkout('goToCart')}
          </Link>
        </p>
      )}
      {cart ? (
        <Content key={cart.revision} initialLines={cart.lines} />
      ) : (
        !failed && <Loading page={page} />
      )}
    </>
  );
}

export function PurchasePage({ page, content }: PageProps) {
  const { current, changed, failed, retry } = useConfirmedUser();
  const [buyer, setBuyer] = useState(current);
  if (current && buyer !== current) setBuyer(current);
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations(page);
  const auth = useTranslations('auth');
  const cart = useTranslations('cart');
  useEffect(() => {
    if (changed) router.replace(loginHref(locale, `/${locale}/${page}`));
  }, [changed, locale, page, router]);
  return (
    <div className={purchasePage}>
      <h1 className="mb-6 text-section font-extrabold lg:mb-8">{t('title')}</h1>
      {failed ? (
        <Notice>
          <p>{auth('connectionFailed')}</p>
          <Button variant="outline" onClick={retry}>
            {cart('retry')}
          </Button>
        </Notice>
      ) : (
        !current && <Loading page={page} />
      )}
      {/* Pause effects and hide private fields while identity is uncertain.
          A different buyer always gets a fresh cart and address form. */}
      {buyer && !changed && (
        <Activity mode={current ? 'visible' : 'hidden'}>
          <LoadCart key={`${buyer}-${locale}`} page={page} content={content} />
        </Activity>
      )}
    </div>
  );
}

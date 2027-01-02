'use client';

import { SampleMark } from '@/components/products/SampleMark';
import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { ArrowLeft, ShoppingBag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { QuantitySelector } from '@/components/products/QuantitySelector';
import {
  PurchasePage,
  purchaseGrid,
  readCart,
  trackCartWrite,
  summaryPanel,
  Thumbnail,
  Totals,
} from '@/components/checkout/PurchasePage';
import type { CartLine } from '@/lib/cart';
import { displayDigits } from '@/lib/digits';
import { contentLang } from '@/lib/persian-text';
import { formatPrice } from '@/lib/utils';

export default function CartPage() {
  return <PurchasePage page="cart" content={Cart} />;
}

type Edit = number | 'remove';

function Cart({ initialLines }: { initialLines: CartLine[] }) {
  const locale = useLocale();
  const t = useTranslations('cart');
  const [lines, setLines] = useState(initialLines);
  // One writer per line. While a request runs, only the last edit needs saving.
  // Keep confirmed responses separate so failures can discard the draft.
  const writers = useRef(new Map<string, Edit>());
  const [pending, setPending] = useState(new Map<string, Edit>());
  const [announcement, setAnnouncement] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const empty = useRef<HTMLHeadingElement>(null);
  const focusIndex = useRef<number | null>(null);

  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const next = list.current?.children[Math.min(index, lines.length - 1)];
    (next?.querySelector<HTMLElement>('h2') ?? empty.current)?.focus();
  }, [lines]);

  useEffect(() => {
    let refresh: AbortController | undefined;
    const reload = async () => {
      if (document.visibilityState !== 'visible') return;
      refresh?.abort();
      refresh = new AbortController();
      const { signal } = refresh;
      try {
        const data = await readCart(locale, signal);
        if (!signal.aborted) setLines(data);
      } catch {
        if (!signal.aborted) toast.error(t('loadFailed'));
      }
    };
    window.addEventListener('focus', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      refresh?.abort();
      window.removeEventListener('focus', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [locale, t]);

  function change(id: string, value: Edit, title: string) {
    const active = writers.current;
    if (active.get(id) === 'remove') return;
    const busy = active.has(id);
    active.set(id, value);
    setPending(new Map(active));
    if (!busy) void trackCartWrite(save(id, title));
  }

  async function save(id: string, title: string) {
    const active = writers.current;
    try {
      while (active.has(id)) {
        const requested = active.get(id);
        if (requested === 'remove') {
          const response = await fetch(`/api/cart/${id}`, { method: 'DELETE' });
          if (!response.ok) throw new Error();
          focusIndex.current = Array.from(
            list.current?.children ?? []
          ).findIndex(row => row.id === id);
          setLines(current => current.filter(item => item.id !== id));
          setAnnouncement(t('removed', { title }));
          break;
        }

        const response = await fetch(`/api/cart/${id}?locale=${locale}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quantity: requested }),
        });
        if (!response.ok) throw new Error();
        const updated: CartLine = await response.json();
        setLines(current =>
          current.map(item => (item.id === id ? updated : item))
        );
        if (updated.unavailable || active.get(id) === requested) break;
      }
    } catch {
      toast.error(
        active.get(id) === 'remove' ? t('removeFailed') : t('updateFailed')
      );
    } finally {
      active.delete(id);
      setPending(new Map(active));
      window.dispatchEvent(new Event('cart:updated'));
    }
  }

  const available = lines.filter(item => !item.unavailable);
  const subtotal = available.reduce((sum, item) => {
    const draft = pending.get(item.id);
    return (
      sum +
      item.product.priceToman *
        (typeof draft === 'number' ? draft : item.quantity)
    );
  }, 0);

  return (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {!lines.length ? (
        <div className="flex flex-col items-center gap-4 rounded-panel bg-muted px-4 py-12 text-center">
          <ShoppingBag aria-hidden="true" className="size-10 text-primary" />
          <h2 ref={empty} tabIndex={-1} className="text-intro font-bold">
            {t('empty')}
          </h2>
          <p className="text-muted-foreground">{t('emptyDescription')}</p>
          <Button asChild className="mt-2 max-w-full">
            <Link href={`/${locale}/explore`}>{t('startShopping')}</Link>
          </Button>
        </div>
      ) : (
        <div className={purchaseGrid}>
          <div className="min-w-0">
            <ul ref={list} role="list" className="divide-y border-y">
              {lines.map(item => (
                <CartRow
                  key={item.id}
                  item={item}
                  pending={pending.get(item.id)}
                  change={change}
                />
              ))}
            </ul>
            <Link
              className="mt-3 inline-flex min-h-control items-center gap-2 font-semibold text-primary hover:underline"
              href={`/${locale}/explore`}
            >
              <ArrowLeft
                aria-hidden="true"
                className="size-5 shrink-0 rtl:rotate-180"
              />
              {t('continueShopping')}
            </Link>
          </div>
          <section
            className={`${summaryPanel} lg:sticky lg:top-[calc(var(--spacing-header)+1.5rem)]`}
            aria-labelledby="summary"
          >
            <h2 className="text-intro font-bold" id="summary">
              {t('orderSummary')}
            </h2>
            <Totals subtotal={subtotal} />
            {!available.length ? (
              <p>{t('noneAvailable')}</p>
            ) : pending.size ? (
              <Button disabled className="w-full">
                {t('saving')}
              </Button>
            ) : (
              <Button asChild className="w-full text-center">
                <Link href={`/${locale}/checkout`}>
                  {t('proceedToCheckout')}
                </Link>
              </Button>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function CartRow({
  item,
  pending,
  change,
}: {
  item: CartLine;
  pending?: Edit;
  change: (id: string, value: Edit, title: string) => void;
}) {
  const locale = useLocale();
  const t = useTranslations('cart');
  const product = useTranslations('product');
  const title = displayDigits(
    item.unavailable ? item.title || t('unavailable') : item.product.title,
    locale
  );
  const image = item.unavailable ? item.imageUrl : item.product.images[0]?.url;
  const quantity = typeof pending === 'number' ? pending : item.quantity;
  return (
    <li id={item.id}>
      <article
        className="grid grid-cols-1 items-start gap-4 py-5 sm:grid-cols-[auto_minmax(0,1fr)]"
        aria-busy={pending !== undefined}
      >
        <div className="flex flex-wrap items-start gap-4 sm:contents">
          <div className="sm:row-span-2">
            <Thumbnail src={image} />
          </div>
          <div className="min-w-0 grow basis-36 space-y-1">
            <SampleMark />
            <h2 className="text-intro font-bold" tabIndex={-1}>
              {item.unavailable ? (
                title
              ) : (
                <Link
                  className="hover:text-primary hover:underline"
                  href={`/${locale}/product/${item.product.slug}`}
                >
                  <bdi lang={contentLang(title, locale)}>{title}</bdi>
                </Link>
              )}
            </h2>
            {item.unavailable ? (
              <>
                {item.title && (
                  <p className="font-semibold text-warning">
                    {t('unavailable')}
                  </p>
                )}
                <p className="text-caption text-muted-foreground">
                  {t('unavailableDescription')}
                </p>
              </>
            ) : (
              <>
                <p className="text-caption text-muted-foreground">
                  <bdi
                    lang={contentLang(item.product.seller.displayName, locale)}
                  >
                    {displayDigits(item.product.seller.displayName, locale)}
                  </bdi>
                </p>
                {quantity > 1 && (
                  <p className="text-caption">
                    {t('unitPrice', {
                      price: formatPrice(item.product.priceToman, locale),
                    })}
                  </p>
                )}
                {(item.product.stock <= 3 ||
                  quantity >= item.product.stock) && (
                  <p className="text-caption font-medium text-warning">
                    {product('unitsInStock', { count: item.product.stock })}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          {!item.unavailable && (
            <QuantitySelector
              productName={title}
              value={quantity}
              max={item.product.stock}
              disabled={pending === 'remove'}
              onChange={next => change(item.id, next, title)}
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            className="text-destructive hover:text-destructive"
            aria-label={t('remove') + ' — ' + title}
            disabled={pending !== undefined}
            onClick={() => change(item.id, 'remove', title)}
          >
            <Trash2 className="size-5" aria-hidden="true" />
          </Button>
          {!item.unavailable && (
            <p className="ms-auto min-w-0 text-intro font-extrabold">
              {formatPrice(item.product.priceToman * quantity, locale)}
            </p>
          )}
        </div>
      </article>
    </li>
  );
}

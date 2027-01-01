'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  AddressDetails,
  AddressSelector,
} from '@/components/checkout/AddressSelector';
import {
  ShippingMethodSelector,
  choiceStyle,
  shippingLabels,
} from '@/components/checkout/ShippingMethodSelector';
import {
  CheckoutSteps,
  stepTitles,
  Notice,
  PurchasePage,
  purchaseGrid,
  summaryPanel,
  Thumbnail,
  Totals,
} from '@/components/checkout/PurchasePage';
import { formatPrice } from '@/lib/utils';
import { displayDigits } from '@/lib/digits';
import { contentLang } from '@/lib/persian-text';
import { SHIPPING_PRICES, type ShippingMethod } from '@/lib/shipping';
import type { Address } from '@/types/database';
import type { CartLine } from '@/lib/cart';

const payments = {
  cash_on_delivery: 'cashOnDelivery',
  bank_transfer: 'bankTransfer',
} as const;

export default function CheckoutPage() {
  return <PurchasePage page="checkout" content={Checkout} />;
}

function Checkout({ initialLines }: { initialLines: CartLine[] }) {
  const router = useRouter();
  const locale = useLocale();
  const format = useFormatter();
  const t = useTranslations('checkout');
  const cart = useTranslations('cart');
  const common = useTranslations('common');
  const [step, setStep] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const paymentGroup = useRef<HTMLFieldSetElement>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [shipping, setShipping] = useState<ShippingMethod | null>(null);
  const [payment, setPayment] =
    useState<keyof typeof payments>('cash_on_delivery');
  const [lines, setLines] = useState<CartLine[] | null>(initialLines);
  const [changes, setChanges] = useState<string[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const revisionNotice = useRef<HTMLDivElement>(null);
  const moving = useRef(false);
  const [placing, setPlacing] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');
  const revised = changes.length > 0;
  const items = (lines ?? [])
    .filter(item => !item.unavailable)
    .filter(item => !revised || item.quantity <= item.product.stock);
  const subtotal = items.reduce(
    (sum, item) => sum + item.product.priceToman * item.quantity,
    0
  );
  const shippingPrice = shipping ? SHIPPING_PRICES[shipping] : null;

  useEffect(() => {
    if (changes.length) revisionNotice.current?.focus();
  }, [changes]);

  useEffect(() => {
    if (moving.current) heading.current?.focus();
    moving.current = false;
  }, [step]);

  function goTo(next: number) {
    if (locked.current) return;
    moving.current = true;
    setError('');
    setAcknowledged(false);
    setStep(next);
  }

  async function startPayment(orderId: string) {
    try {
      const response = await fetch(`/api/payments/create?locale=${locale}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      const result = await response.json();
      if (
        response.status === 409 &&
        result.orderCanceled &&
        result.cartRestored
      ) {
        toast.error(t('paymentPreflightIssues'), {
          description: t('adjustCart'),
        });
        router.replace(`/${locale}/cart`);
        return;
      }
      if (
        !response.ok ||
        typeof result.redirectUrl !== 'string' ||
        !result.redirectUrl.trim()
      )
        throw new Error();
      window.location.assign(result.redirectUrl);
    } catch {
      toast.error(t('paymentFailed'));
      router.replace(`/${locale}/order/${orderId}`);
    }
  }

  async function placeOrder() {
    if (
      locked.current ||
      !address ||
      !shipping ||
      !items.length ||
      (revised && !acknowledged)
    )
      return;
    locked.current = true;
    setPlacing(true);
    setError('');
    const reviewedLines = items.map(({ id, quantity, product }) => ({
      id,
      quantity,
      unitPriceToman: product.priceToman,
    }));
    try {
      const response = await fetch(`/api/orders?locale=${locale}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewedLines,
          addressId: address.id,
          shippingMethod: shipping,
          paymentMethod: payment,
        }),
      });
      if (response.status === 409) {
        const { itemIds: affected, revisedCart } = await response.json();
        // Name private or withdrawn lines only from the last review. A cart
        // addition in another tab never becomes part of this order.
        const titles = items
          .filter(item => affected.includes(item.id))
          .map(item => item.product.title);
        setAcknowledged(false);
        setChanges(titles.length ? titles : [cart('unavailable')]);
        setLines(
          Array.isArray(revisedCart)
            ? revisedCart.filter((line: CartLine) =>
                reviewedLines.some(item => item.id === line.id)
              )
            : null
        );
      } else {
        if (!response.ok) throw new Error();
        // A successful POST has committed, even if the body was lost in transit.
        // Keep the lock through payment setup and navigation.
        const order = await response.json().catch(() => null);
        if (order?.id) {
          void startPayment(order.id);
        } else {
          toast.error(t('orderDetailsUnavailable'));
          router.replace(`/${locale}/account/orders`);
        }
        return;
      }
    } catch {
      setError(t('orderFailed'));
    }
    locked.current = false;
    setPlacing(false);
  }

  const changeNotice = revised && (
    <div
      ref={revisionNotice}
      role="alert"
      tabIndex={-1}
      className="space-y-2 rounded-panel bg-warning-surface p-4 text-warning"
    >
      <p className="font-bold">{t('cartChanged')}</p>
      <ul className="list-disc ps-5">
        {changes.map((title, index) => (
          <li key={index}>
            <bdi lang={contentLang(title, locale)}>
              {displayDigits(title, locale)}
            </bdi>
          </li>
        ))}
      </ul>
      {!!items.length && <p>{t('reviewChanges')}</p>}
      <Link
        className="inline-flex min-h-control items-center underline"
        href={`/${locale}/cart`}
      >
        {t('goToCart')}
      </Link>
    </div>
  );

  if (!items.length)
    return (
      <div className="space-y-4">
        {changeNotice}
        {!lines ? (
          <p>{t('cartLoadFailed')}</p>
        ) : (
          <>
            <h2 className="text-intro font-bold">
              {lines.length ? cart('noneAvailable') : t('emptyCart')}
            </h2>
            <p className="text-muted-foreground">{t('emptyCartDescription')}</p>
            {!revised && !!lines.length && (
              <Button asChild variant="outline">
                <Link href={`/${locale}/cart`}>{t('goToCart')}</Link>
              </Button>
            )}
            <div>
              <Button asChild>
                <Link href={`/${locale}/explore`}>{t('startShopping')}</Link>
              </Button>
            </div>
          </>
        )}
      </div>
    );

  const navigation = (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
      {step > 1 && (
        <Button
          variant="outline"
          className="min-w-0 gap-2"
          disabled={placing}
          onClick={() => goTo(step - 1)}
        >
          <ChevronLeft
            aria-hidden="true"
            className="size-5 shrink-0 rtl:rotate-180"
          />
          {common('previous')}
        </Button>
      )}
      {step < 3 ? (
        <Button
          className="ms-auto min-w-0 gap-2"
          disabled={!address || (step === 2 && !shipping)}
          onClick={() => goTo(step + 1)}
        >
          {common('next')}
          <ChevronRight
            aria-hidden="true"
            className="size-5 shrink-0 rtl:rotate-180"
          />
        </Button>
      ) : (
        <Button
          key={revised ? 'confirm' : 'place'}
          className="min-w-0 grow"
          disabled={placing || (revised && !acknowledged)}
          onClick={placeOrder}
        >
          {placing
            ? t('placing')
            : revised
              ? t('confirmRevisedOrder')
              : t('placeOrder')}
        </Button>
      )}
    </div>
  );

  return (
    <>
      <CheckoutSteps step={step} goTo={goTo} placing={placing} />
      <div className={purchaseGrid}>
        <div className="min-w-0 space-y-5">
          <h2 tabIndex={-1} ref={heading} className="text-intro font-bold">
            {t(stepTitles[step - 1])}
          </h2>
          {step === 1 && (
            <AddressSelector selected={address} onSelect={setAddress}>
              {navigation}
            </AddressSelector>
          )}
          {step === 2 && (
            <>
              <ShippingMethodSelector
                selectedMethod={shipping}
                onMethodSelect={setShipping}
              />
              {navigation}
            </>
          )}
          {step === 3 && address && shipping && (
            <>
              <fieldset
                ref={paymentGroup}
                disabled={placing}
                className="min-w-0 space-y-3"
                aria-labelledby="payment-method"
              >
                <h3 id="payment-method" className="mb-3 font-bold">
                  {t('paymentMethod')}
                </h3>
                {(['cash_on_delivery', 'bank_transfer'] as const).map(
                  method => (
                    <label className={choiceStyle} key={method}>
                      <input
                        type="radio"
                        name="payment"
                        value={method}
                        className="mt-1 size-5 shrink-0 accent-primary"
                        checked={payment === method}
                        onChange={() => setPayment(method)}
                      />
                      {t(payments[method])}
                    </label>
                  )
                )}
              </fieldset>
              <h3 className="font-bold">{t('orderReview')}</h3>
              <dl className="divide-y border-y">
                {[
                  {
                    label: t('shippingAddress'),
                    value: <AddressDetails address={address} />,
                    target: 1,
                  },
                  {
                    label: t('shippingMethod'),
                    value: t(shippingLabels[shipping]),
                    target: 2,
                  },
                  {
                    label: t('paymentMethod'),
                    value: t(payments[payment]),
                    target: 3,
                  },
                ].map(({ label, value, target }) => (
                  <div key={label} className="py-3">
                    <dt className="flex flex-wrap items-center justify-between gap-x-3 text-caption font-semibold text-muted-foreground">
                      {label}
                      <Button
                        variant="link"
                        className="px-0 text-caption"
                        disabled={placing}
                        aria-label={t('change') + ' — ' + label}
                        onClick={() => {
                          if (target !== 3) goTo(target);
                          else
                            paymentGroup.current
                              ?.querySelector<HTMLInputElement>('input:checked')
                              ?.focus();
                        }}
                      >
                        {t('change')}
                      </Button>
                    </dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>

        <section className={summaryPanel} aria-labelledby="summary">
          <h2 id="summary" className="text-intro font-bold">
            {t('orderSummary')}
          </h2>
          {changeNotice}
          <ul role="list" className="divide-y">
            {items.map(({ id, product, quantity }) => (
              <li className="flex flex-wrap items-start gap-3 py-3" key={id}>
                <Thumbnail src={product.images[0]?.url} small />
                <div className="min-w-0 grow basis-32">
                  <p
                    className="font-semibold"
                    dir="auto"
                    lang={contentLang(product.title, locale)}
                  >
                    {displayDigits(product.title, locale)}
                  </p>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className="text-caption text-muted-foreground">
                      {t('quantity')} · {format.number(quantity)}
                    </span>
                    <span className="font-bold">
                      {formatPrice(product.priceToman * quantity, locale)}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t pt-4">
            <Totals subtotal={subtotal} shipping={shippingPrice} />
          </div>
          {step === 3 && revised && (
            <label className="flex min-h-control cursor-pointer items-start gap-3 font-semibold">
              <input
                type="checkbox"
                className="mt-1 size-5 shrink-0 accent-primary"
                checked={acknowledged}
                disabled={placing}
                onChange={event => setAcknowledged(event.target.checked)}
              />
              {t('acknowledgeRevision')}
            </label>
          )}
          {error && <Notice>{error}</Notice>}
          {step === 3 && navigation}
        </section>
      </div>
    </>
  );
}

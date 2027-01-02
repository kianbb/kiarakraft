'use client';

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  ShippingMethodSelector,
  choiceStyle,
  shippingLabels,
} from '@/components/checkout/ShippingMethodSelector';
import {
  AddressSkeleton,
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
import { shippingPriceToman, type ShippingMethod } from '@/lib/shipping';
import { bankTransfer, paymentMethods } from '@/lib/payments/methods';
import { checkoutRequest, type DeliveryAddress } from '@/lib/checkout-review';
import type { CartLine } from '@/lib/cart';

// Visitors see the purchase shell first. Load the editor and its dialog
// only for a signed-in buyer with items to check out.
const addresses = () => import('@/components/checkout/AddressSelector');
const AddressSelector = lazy(async () => {
  try {
    return { default: (await addresses()).AddressSelector };
  } catch {
    return { default: AddressLoadFailure };
  }
});

// Both React and the chunk loader can cache a failed download. A fresh
// document retries it before the buyer has been able to leave step one.
function AddressLoadFailure() {
  const t = useTranslations('checkout');
  const cart = useTranslations('cart');
  return (
    <Notice>
      <p>{t('addressLoadFailed')}</p>
      <Button variant="outline" onClick={() => window.location.reload()}>
        {cart('retry')}
      </Button>
    </Notice>
  );
}

const AddressDetails = lazy(async () => ({
  default: (await addresses()).AddressDetails,
}));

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
  const [address, setAddress] = useState<DeliveryAddress | null>(null);
  const [shipping, setShipping] = useState<ShippingMethod | null>(null);
  const [payment, setPayment] =
    useState<(typeof paymentMethods)[number]>(bankTransfer);
  const [revisedLines, setRevisedLines] = useState<CartLine[] | null>();
  const lines = revisedLines === undefined ? initialLines : revisedLines;
  const [prices, setPrices] = useState<Partial<Record<ShippingMethod, number>>>(
    {}
  );
  const [changes, setChanges] = useState<{
    titles: string[];
    address?: 'addressChanged' | 'addressGone';
    shipping: boolean;
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const revisionNotice = useRef<HTMLDivElement>(null);
  const moving = useRef(false);
  const [placing, setPlacing] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');
  const revised = changes !== null;
  const items = (lines ?? [])
    .filter(item => !item.unavailable)
    .filter(item => !revisedLines || item.quantity <= item.product.stock);
  const subtotal = items.reduce(
    (sum, item) => sum + item.product.priceToman * item.quantity,
    0
  );
  const shippingPrice = shipping
    ? (prices[shipping] ?? shippingPriceToman(shipping))
    : null;

  useEffect(() => {
    if (changes) revisionNotice.current?.focus();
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
        body: JSON.stringify({ orderId, paymentMethod: payment.id }),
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
      shippingPrice === null ||
      !items.length ||
      (revised && !acknowledged)
    )
      return;
    locked.current = true;
    setPlacing(true);
    setError('');
    const request = checkoutRequest(items, address, shipping, shippingPrice);
    try {
      const response = await fetch(`/api/orders?locale=${locale}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (response.status === 409) {
        const {
          itemIds: affected,
          revisedCart,
          revisedAddress,
          shippingPriceToman,
        }: {
          itemIds: string[];
          revisedCart: CartLine[] | null;
          revisedAddress?: DeliveryAddress | null;
          shippingPriceToman?: number;
        } = await response.json();
        // Name private or withdrawn lines only from the last review. A cart
        // addition in another tab never becomes part of this order.
        const titles = items
          .filter(item => affected.includes(item.id))
          .map(item => item.product.title);
        setAcknowledged(false);
        if (revisedAddress !== undefined) setAddress(revisedAddress);
        if (revisedAddress === null) setStep(1);
        if (shippingPriceToman !== undefined) {
          setPrices(current => ({
            ...current,
            [shipping]: shippingPriceToman,
          }));
        }
        setChanges({
          titles:
            affected.length && !titles.length ? [cart('unavailable')] : titles,
          address:
            revisedAddress === null
              ? 'addressGone'
              : revisedAddress
                ? 'addressChanged'
                : undefined,
          shipping: shippingPriceToman !== undefined,
        });
        // A delivery-only conflict leaves the reviewed selection intact, even
        // if the separate cart refresh failed or picked up a later edit.
        if (affected.length) {
          setRevisedLines(
            Array.isArray(revisedCart)
              ? revisedCart.filter(line =>
                  request.reviewed.lines.some(item => item.id === line.id)
                )
              : null
          );
        }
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
      {changes.address && (
        <p className="font-bold">
          {t(
            step !== 1 && changes.address === 'addressGone'
              ? 'addressChanged'
              : changes.address
          )}
        </p>
      )}
      {changes.shipping && (
        <p className="font-bold">{t('deliveryPriceChanged')}</p>
      )}
      {!!changes.titles.length && (
        <>
          <p className="font-bold">{t('cartChanged')}</p>
          <ul className="list-disc ps-5">
            {changes.titles.map((title, index) => (
              <li key={index}>
                <bdi lang={contentLang(title, locale)}>
                  {displayDigits(title, locale)}
                </bdi>
              </li>
            ))}
          </ul>
        </>
      )}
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
          {step === 1 && changeNotice}
          {step === 1 && (
            <Suspense fallback={<AddressSkeleton />}>
              <AddressSelector selected={address} onSelect={setAddress}>
                {navigation}
              </AddressSelector>
            </Suspense>
          )}
          {step === 2 && (
            <>
              <ShippingMethodSelector
                prices={prices}
                selectedMethod={shipping}
                onMethodSelect={setShipping}
              />
              {navigation}
            </>
          )}
          {step === 3 && address && shipping && (
            <>
              <fieldset
                disabled={placing}
                className="min-w-0 space-y-3"
                aria-labelledby="payment-method"
              >
                <h3 id="payment-method" className="mb-3 font-bold">
                  {t('paymentMethod')}
                </h3>
                {paymentMethods.map(method => (
                  <label
                    className={
                      method.available
                        ? choiceStyle
                        : 'flex min-h-control items-center gap-3 rounded-panel border p-4 text-muted-foreground'
                    }
                    key={method.id}
                  >
                    <input
                      type="radio"
                      name="payment"
                      value={method.id}
                      disabled={!method.available}
                      aria-label={t(method.label)}
                      aria-describedby={
                        method.available ? 'transfer-hint' : undefined
                      }
                      className="mt-1 size-5 shrink-0 accent-primary"
                      checked={payment.id === method.id}
                      onChange={() => setPayment(method)}
                    />
                    <span>
                      {t(method.label)}
                      {method.available && (
                        <span
                          id="transfer-hint"
                          className="mt-1 block text-caption text-muted-foreground"
                        >
                          {t(
                            process.env.NEXT_PUBLIC_KK_STAGING === 'true'
                              ? 'previewPayment'
                              : 'transferHint'
                          )}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </fieldset>
              <h3 className="font-bold">{t('orderReview')}</h3>
              <dl className="divide-y border-y">
                {[
                  {
                    label: t('shippingAddress'),
                    value: (
                      <Suspense fallback={<AddressSkeleton />}>
                        <AddressDetails address={address} />
                      </Suspense>
                    ),
                    target: 1,
                  },
                  {
                    label: t('shippingMethod'),
                    value: t(shippingLabels[shipping]),
                    target: 2,
                  },
                  {
                    label: t('paymentMethod'),
                    value: t(payment.label),
                    target: null,
                  },
                ].map(({ label, value, target }) => (
                  <div key={label} className="py-3">
                    <dt className="flex flex-wrap items-center justify-between gap-x-3 text-caption font-semibold text-muted-foreground">
                      {label}
                      {target && (
                        <Button
                          variant="link"
                          className="px-0 text-caption"
                          disabled={placing}
                          aria-label={t('change') + ' — ' + label}
                          onClick={() => goTo(target)}
                        >
                          {t('change')}
                        </Button>
                      )}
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
          {step !== 1 && changeNotice}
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

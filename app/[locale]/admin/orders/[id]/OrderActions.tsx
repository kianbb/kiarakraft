'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Notice } from '@/components/checkout/PurchasePage';
import { shippingLabels } from '@/components/checkout/PurchaseSummary';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import type { OperatorOrder } from '@/lib/operator-orders';
import { isPickup, SHIPPING_METHODS } from '@/lib/shipping';
import { displayOrderNumber } from '@/lib/digits';
import { formatPrice } from '@/lib/utils';

type Action =
  'confirm' | 'send' | 'deliver' | 'cancel' | 'tracking' | 'return' | 'sync';
type Draft = {
  amountToman: string;
  reference: string;
  trackingNo: string;
  notes: string;
  method: string;
};
const blank: Draft = {
  amountToman: '',
  reference: '',
  trackingNo: '',
  notes: '',
  method: '',
};

function requestFor(order: OperatorOrder, action: Action, draft: Draft) {
  const { id, shipping } = order;
  const { amountToman, reference, trackingNo, notes, method } = draft;
  if (action === 'confirm')
    return {
      url: '/api/admin/payments/mark-paid',
      method: 'POST',
      body: { orderId: id, amountToman, reference },
    };
  if (action === 'sync' && !shipping) {
    return {
      url: `/api/admin/orders/${encodeURIComponent(id)}/status`,
      method: 'PATCH',
      body: { action: 'record_shipment', expectedStatus: order.status, method },
    };
  }
  if (action === 'tracking' || action === 'return' || action === 'sync') {
    if (!shipping) throw new Error('Missing shipment');
    return {
      url: `/api/admin/shipping/${encodeURIComponent(shipping.id)}`,
      method: 'PUT',
      body: {
        expectedUpdatedAt: shipping.updatedAt,
        status:
          action === 'return'
            ? 'RETURNED'
            : action === 'sync'
              ? order.status
              : shipping.status,
        ...(action === 'tracking' && { trackingNo }),
      },
    };
  }
  return {
    url: `/api/admin/orders/${encodeURIComponent(id)}/status`,
    method: 'PATCH',
    body: {
      action:
        action === 'send'
          ? 'mark_shipped'
          : action === 'deliver'
            ? 'mark_delivered'
            : 'cancel',
      expectedStatus: order.status,
      expectedShipping: shipping?.updatedAt ?? null,
      ...(action === 'cancel' && {
        expectedPayment: order.payment?.status ?? null,
      }),
      ...(action === 'send' && { trackingNo, notes }),
      ...(!shipping && action !== 'cancel' && { method }),
    },
  };
}

async function write(order: OperatorOrder, action: Action, draft: Draft) {
  try {
    const { url, method, body } = requestFor(order, action, draft);
    const response = await fetch(url, {
      method,
      signal: AbortSignal.timeout(20_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.status === 403 || response.status === 401) return 'denied';
    if (response.status === 429) return 'later';
    if (response.status === 409 && action === 'confirm') {
      const conflict = await response.json();
      return conflict.error === 'STOCK_UNAVAILABLE'
        ? 'stockUnavailable'
        : 'changed';
    }
    if (response.status === 409 || response.status === 404) return 'changed';
    if (response.status === 400 && action === 'confirm')
      return (await response.json()).error === 'AMOUNT_MISMATCH'
        ? 'mismatch'
        : 'invalid';
    if (response.status === 400) return 'checkDetails';
    if (response.ok && (await response.json()).ok) return 'saved';
  } catch {
    // The transaction may already have committed.
  }
  return 'unknown';
}

type Result = Awaited<ReturnType<typeof write>>;
function outcome(
  previous: OperatorOrder,
  current: OperatorOrder,
  result: Result
) {
  if (result !== 'unknown') return result;
  if (
    current.status !== previous.status ||
    current.shipping?.updatedAt !== previous.shipping?.updatedAt ||
    current.payment?.status !== previous.payment?.status
  )
    return 'changed';
  return 'unchanged';
}

export function OrderActions({
  order,
  onRead,
}: {
  order: OperatorOrder;
  onRead: (order: OperatorOrder) => void;
}) {
  const preview = process.env.NEXT_PUBLIC_KK_STAGING === 'true';
  const t = useTranslations('operatorOrders');
  const checkout = useTranslations('checkout');
  const seller = useTranslations('seller');
  const locale = useLocale();
  const router = useRouter();
  const [draft, setDraft] = useState(blank);
  const [target, setTarget] = useState<Action | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<
    Result | 'unchanged' | 'loadFailed' | null
  >(null);
  const [retry, setRetry] = useState<Result | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const writing = useRef(false);
  const { next, status, shipping } = order;
  const editable =
    shipping?.historyReadable &&
    (status === 'SHIPPED' || status === 'DELIVERED') &&
    shipping.status !== 'RETURNED';
  const missingShipment =
    !shipping && (status === 'SHIPPED' || status === 'DELIVERED');
  const sync =
    missingShipment ||
    (editable &&
      status !== shipping.status &&
      shipping.allowed.some(state => state === status));
  const main =
    next === 'confirm' || next === 'send' || next === 'deliver' ? next : null;
  const canCancel =
    (status === 'PENDING' || status === 'PAID') &&
    (!shipping || shipping.status === 'PROCESSING');
  const pickup = isPickup(shipping?.method ?? draft.method);
  const email =
    target === 'confirm' ||
    (order.payment?.status === 'PAID' &&
      ((target === 'send' && !pickup) || target === 'deliver'));

  // Tracking saves and retry reads have no dialog to restore focus.
  useEffect(() => {
    if (message === 'saved') feedback.current?.focus();
  }, [message]);

  async function save(action: Action | null) {
    if (writing.current) return;
    writing.current = true;
    setPending(true);
    setMessage(null);
    const result = action ? await write(order, action, draft) : retry;
    if (result === 'saved' || result === 'changed' || result === 'unknown') {
      try {
        const response = await fetch(
          `/api/admin/orders/${encodeURIComponent(order.id)}?locale=${locale}`,
          { cache: 'no-store', signal: AbortSignal.timeout(10_000) }
        );
        if (!response.ok) throw new Error();
        const current: OperatorOrder = await response.json();
        if (current.id !== order.id) throw new Error();
        onRead(current);
        setMessage(outcome(order, current, result));
        setRetry(null);
        if (result === 'saved') setDraft(blank);
        router.refresh();
      } catch {
        setMessage('loadFailed');
        setRetry(result);
      }
    } else {
      setMessage(result);
    }
    setPending(false);
    setTarget(null);
    writing.current = false;
  }

  function input(name: keyof Draft) {
    return {
      disabled: pending || retry === 'saved',
      value: draft[name],
      onChange: (
        event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
      ) => setDraft({ ...draft, [name]: event.target.value }),
    };
  }

  const secondary: Action[] = [];
  if (canCancel) secondary.push('cancel');
  if (sync) secondary.push('sync');
  if (editable && shipping.allowed.includes('RETURNED'))
    secondary.push('return');

  return (
    <section className="space-y-4 rounded-panel border bg-card p-4 sm:p-6">
      <h2 className="text-intro font-bold">{t('next')}</h2>
      {message && (
        <div
          ref={feedback}
          tabIndex={-1}
          role={message === 'saved' ? 'status' : undefined}
        >
          {message === 'saved' ? (
            <p className="font-semibold text-success">{t(message)}</p>
          ) : (
            <Notice>
              <p>{t(message)}</p>
              {message === 'changed' &&
                (draft.amountToman ||
                  draft.reference ||
                  draft.notes ||
                  draft.trackingNo) && (
                  <details>
                    <summary className="min-h-control cursor-pointer font-semibold">
                      {t('previousInput')}
                    </summary>
                    {[
                      draft.amountToman,
                      draft.reference,
                      draft.trackingNo,
                      draft.notes,
                    ]
                      .filter(Boolean)
                      .map((text, index) => (
                        <p key={index}>
                          <bdi>{text}</bdi>
                        </p>
                      ))}
                  </details>
                )}
              {retry && (
                <Button
                  variant="outline"
                  className="max-w-full"
                  disabled={pending}
                  onClick={() => void save(null)}
                >
                  {t('retry')}
                </Button>
              )}
            </Notice>
          )}
        </div>
      )}
      {!main && (
        <p
          className={
            next === 'moneyHeld' || next === 'repair'
              ? 'font-bold text-warning'
              : ''
          }
        >
          {t(next)}
        </p>
      )}
      <form
        className="space-y-4"
        onSubmit={event => {
          event.preventDefault();
          if (!main || writing.current || retry) return;
          trigger.current = (event.nativeEvent as SubmitEvent)
            .submitter as HTMLButtonElement;
          setMessage(null);
          setTarget(main);
        }}
      >
        {main === 'confirm' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="min-w-0 space-y-1">
              <span className="block font-semibold">{t('amount')}</span>
              <Input
                required
                dir="ltr"
                inputMode="numeric"
                maxLength={32}
                {...input('amountToman')}
                aria-invalid={message === 'mismatch'}
              />
            </label>
            <label className="min-w-0 space-y-1">
              <span className="block font-semibold">{t('reference')}</span>
              <Input
                required
                dir="auto"
                maxLength={500}
                {...input('reference')}
              />
            </label>
          </div>
        )}
        {((main === 'send' && !shipping) || missingShipment) && (
          <label className="block space-y-1">
            <span className="block font-semibold">
              {checkout('shippingMethod')}
            </span>
            <select
              required
              className="min-h-control w-full rounded-control border border-input bg-background p-2"
              {...input('method')}
            >
              <option value="">{t('choose')}</option>
              {SHIPPING_METHODS.map(method => (
                <option key={method} value={method}>
                  {checkout(shippingLabels[method])}
                </option>
              ))}
            </select>
          </label>
        )}
        {main === 'send' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="min-w-0 space-y-1">
              <span className="block font-semibold">
                {t('trackingOptional')}
              </span>
              <Input dir="auto" maxLength={150} {...input('trackingNo')} />
            </label>
            <label className="min-w-0 space-y-1">
              <span className="block font-semibold">{t('notes')}</span>
              <Input dir="auto" maxLength={1000} {...input('notes')} />
            </label>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {main && (
            <Button
              type="submit"
              aria-haspopup="dialog"
              disabled={pending || !!retry}
              className="max-w-full"
            >
              {t(main)}
            </Button>
          )}
          {secondary.map(action => (
            <Button
              key={action}
              type="button"
              variant="outline"
              aria-haspopup="dialog"
              disabled={pending || !!retry}
              className="max-w-full"
              onClick={event => {
                if (
                  action === 'sync' &&
                  missingShipment &&
                  !event.currentTarget.form?.reportValidity()
                )
                  return;
                trigger.current = event.currentTarget;
                setMessage(null);
                setTarget(action);
              }}
            >
              {t(action)}
            </Button>
          ))}
        </div>
      </form>
      {editable && (
        <form
          className="flex flex-wrap items-end gap-3 border-t pt-4"
          onSubmit={event => {
            event.preventDefault();
            if (!pending && !retry && draft.trackingNo.trim())
              void save('tracking');
          }}
        >
          <label className="min-w-0 grow basis-56 space-y-1">
            <span className="block font-semibold">{t('newTracking')}</span>
            <Input dir="auto" maxLength={150} {...input('trackingNo')} />
          </label>
          <Button
            type="submit"
            className="max-w-full"
            variant="outline"
            disabled={pending || !!retry || !draft.trackingNo.trim()}
          >
            {t('tracking')}
          </Button>
        </form>
      )}
      <Dialog
        open={!!target}
        onOpenChange={open => {
          if (!open && !writing.current) setTarget(null);
        }}
      >
        <DialogContent
          onCloseAutoFocus={event => {
            event.preventDefault();
            (feedback.current ?? trigger.current)?.focus();
          }}
        >
          {target && (
            <>
              <DialogTitle>{t(target)}</DialogTitle>
              <DialogDescription>
                {t('question', {
                  amount: formatPrice(order.totalToman, locale),
                  id: displayOrderNumber(order.id, locale),
                })}
                {target === 'send' && pickup && (
                  <span className="mt-2 block">{seller('confirmPickup')}</span>
                )}
                {email && (
                  <span className="mt-2 block">
                    {t(preview ? 'previewEmail' : 'email')}
                  </span>
                )}
                {(preview
                  ? target === 'cancel' || target === 'return'
                  : target === 'cancel' && status === 'PAID') && (
                  <span className="mt-2 block font-bold text-warning">
                    {t(preview ? 'previewOrder' : 'moneyHeld')}
                  </span>
                )}
              </DialogDescription>
              <div className="flex flex-wrap justify-end gap-2">
                <DialogClose asChild>
                  <Button
                    className="max-w-full"
                    variant="outline"
                    disabled={pending}
                  >
                    {t('back')}
                  </Button>
                </DialogClose>
                <Button
                  className="max-w-full"
                  variant={target === 'cancel' ? 'destructive' : 'default'}
                  disabled={pending}
                  onClick={() => void save(target)}
                >
                  {t(pending ? 'saving' : 'accept')}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

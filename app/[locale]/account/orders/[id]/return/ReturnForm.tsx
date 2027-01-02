'use client';

import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReturnStatus } from '@prisma/client';
import { Thumbnail } from '@/components/checkout/PurchaseSummary';
import {
  Confirmation,
  DraftNotice,
  SubmissionError,
  textArea,
  useSubmission,
} from '@/components/order/Submission';
import { Button } from '@/components/ui/button';
import { contentLang } from '@/lib/persian-text';
import { formatPrice } from '@/lib/utils';

type Item = {
  id: string;
  title: string;
  image?: string;
  quantity: number;
  unitPriceToman: number;
};
type Stored = { status: ReturnStatus; reason: string | null };

export function StoredReturn({ request }: { request: Stored }) {
  const t = useTranslations('orders');
  const locale = useLocale();
  const { status, reason } = request;
  return (
    <>
      <p className="font-semibold">
        {t(`return${status[0]}${status.slice(1).toLowerCase()}`)}
      </p>
      {reason && (
        <p
          dir="auto"
          lang={contentLang(reason, locale)}
          className="whitespace-pre-wrap"
        >
          {reason}
        </p>
      )}
    </>
  );
}

export function ReturnForm({
  orderId,
  items,
  children,
}: {
  orderId: string;
  items: Item[];
  children: ReactNode;
}) {
  const locale = useLocale();
  const t = useTranslations('returns');
  // Keep the selected title for the receipt when a refresh removes the item.
  const [item, setItem] = useState<Item | undefined>(items[0]);
  const selected = item?.id ?? '';
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);
  const { ready, pending, saved, error, send } = useSubmission<
    Stored & { orderItemId: string }
  >('returns', selected);
  if (!item) return children;
  const draft = reason.trim();
  if (saved)
    return (
      <>
        <Confirmation>
          <h2 className="text-intro font-bold">
            <bdi lang={contentLang(item.title, locale)}>{item.title}</bdi>
          </h2>
          <StoredReturn request={saved} />
        </Confirmation>
        {saved.reason !== draft && (
          <DraftNotice>
            <p>{t('different')}</p>
            <p dir="auto" className="whitespace-pre-wrap">
              {reason}
            </p>
          </DraftNotice>
        )}
        {items.some(row => row.id !== selected) && (
          <Button
            variant="outline"
            className="max-w-full"
            onClick={() => window.location.reload()}
          >
            {t('another')}
          </Button>
        )}
      </>
    );

  const form = (
    <form
      method="post"
      noValidate
      className="space-y-5"
      onSubmit={event => {
        event.preventDefault();
        if (draft.length < 10 || draft.length > 1000) {
          setInvalid(true);
          event.currentTarget.querySelector('textarea')?.focus();
          return;
        }
        const params = new URLSearchParams({ orderId, orderItemId: selected });
        void send(
          { orderId, orderItemId: selected, reason: draft },
          `/api/returns?${params}`,
          row =>
            row.orderItemId === selected &&
            !!row.status &&
            (row.reason === null || typeof row.reason === 'string')
        );
      }}
    >
      <fieldset className="min-w-0 space-y-3" disabled={pending}>
        <legend className="mb-3 text-intro font-bold">{t('selectItem')}</legend>
        {items.map(row => (
          <label
            key={row.id}
            className="flex cursor-pointer flex-wrap items-center gap-3 rounded-panel border p-3 has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name="item"
              className="size-5 shrink-0 accent-primary"
              checked={row.id === selected}
              onChange={() => {
                setItem(row);
                setInvalid(false);
              }}
              value={row.id}
            />
            <Thumbnail small src={row.image} />
            <span className="min-w-0 grow basis-40 space-y-1">
              <bdi
                className="block font-bold"
                lang={contentLang(row.title, locale)}
              >
                {row.title}
              </bdi>
              <span className="text-caption">
                {new Intl.NumberFormat(locale).format(row.quantity)} ×{' '}
                {formatPrice(row.unitPriceToman, locale)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="space-y-2">
        <label htmlFor="reason" className="block font-semibold">
          {t('reasonForReturn')}
        </label>
        <p id="limits" className="text-caption text-muted-foreground">
          {t('limits', { min: 10, max: 1000 })}
        </p>
        <textarea
          id="reason"
          dir="auto"
          className={textArea}
          rows={5}
          required
          minLength={10}
          maxLength={1000}
          disabled={pending}
          value={reason}
          aria-invalid={invalid}
          aria-describedby={invalid ? 'limits short' : 'limits'}
          onChange={event => {
            setReason(event.target.value);
            setInvalid(false);
          }}
        />
        {invalid && (
          <p id="short" role="alert" className="text-destructive">
            {t('tooShort', { min: 10 })}
          </p>
        )}
      </div>
      {error && <SubmissionError kind="returns" code={error} />}
      <Button className="max-w-full" type="submit" disabled={!ready || pending}>
        {t(pending ? 'submitting' : 'submitRequest')}
      </Button>
    </form>
  );

  return (
    <>
      <p className="text-muted-foreground">{t('returnPolicy')}</p>
      {form}
      {children}
    </>
  );
}

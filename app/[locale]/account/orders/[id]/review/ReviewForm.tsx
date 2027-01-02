'use client';

import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Star } from 'lucide-react';
import {
  Confirmation,
  DraftNotice,
  SubmissionError,
  textArea,
  useSubmission,
} from '@/components/order/Submission';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { contentLang } from '@/lib/persian-text';

type Stored = {
  status: string;
  rating: number;
  title: string | null;
  body: string | null;
};

function useRatingLabel() {
  const t = useTranslations('reviews');
  return (rating: number) => t('score', { rating, word: t(`rating${rating}`) });
}

function StoredReview({ review }: { review: Stored }) {
  const t = useTranslations('reviews');
  const locale = useLocale();
  const label = useRatingLabel();
  const { status, rating, title, body } = review;
  return (
    <div className="space-y-2">
      <p className="font-bold">
        {t(
          status === 'APPROVED'
            ? 'published'
            : status === 'PENDING'
              ? 'waiting'
              : 'unpublished'
        )}
      </p>
      <p>{label(rating)}</p>
      {title && (
        <p
          dir="auto"
          className="font-semibold"
          lang={contentLang(title, locale)}
        >
          {title}
        </p>
      )}
      {body && (
        <p
          dir="auto"
          className="whitespace-pre-wrap"
          lang={contentLang(body, locale)}
        >
          {body}
        </p>
      )}
    </div>
  );
}

export function ReviewForm({
  orderId,
  productId,
  review,
}: {
  orderId: string;
  productId: string;
  review?: Stored;
}) {
  const t = useTranslations('reviews');
  const label = useRatingLabel();
  const id = useId();
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [missing, setMissing] = useState(false);
  const { ready, pending, saved, error, send } = useSubmission<
    Stored & { productId: string }
  >('reviews', productId);
  const draft = { rating, title: title.trim(), body: body.trim() };
  if (saved) {
    const different =
      saved.rating !== rating ||
      (saved.title ?? '') !== draft.title ||
      (saved.body ?? '') !== draft.body;
    return (
      <>
        <Confirmation>
          <StoredReview review={saved} />
        </Confirmation>
        {different && (
          <DraftNotice>
            <p>{t('different')}</p>
            <p>{label(rating)}</p>
            <p dir="auto">{title}</p>
            <p dir="auto" className="whitespace-pre-wrap">
              {body}
            </p>
          </DraftNotice>
        )}
      </>
    );
  }

  if (review) return <StoredReview review={review} />;

  return (
    <form
      method="post"
      className="space-y-5"
      noValidate
      onSubmit={event => {
        event.preventDefault();
        if (!rating) {
          setMissing(true);
          event.currentTarget.querySelector('input')?.focus();
          return;
        }
        void send(
          { orderId, productId, ...draft },
          `/api/reviews/check?orderId=${encodeURIComponent(orderId)}`,
          row =>
            row.productId === productId &&
            !!row.status &&
            Number.isInteger(row.rating) &&
            'title' in row &&
            'body' in row
        );
      }}
    >
      <fieldset disabled={pending} className="min-w-0">
        <legend className="mb-2 font-semibold">{t('rating')}</legend>
        <div className="flex flex-wrap">
          {[1, 2, 3, 4, 5].map(value => (
            <label
              key={value}
              className="relative grid size-[44px] cursor-pointer place-items-center rounded-control text-primary has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                name="rating"
                type="radio"
                required
                value={value}
                checked={rating === value}
                onChange={() => {
                  setRating(value);
                  setMissing(false);
                }}
                aria-label={label(value)}
                aria-describedby={missing ? `${id}-error` : undefined}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
              <Star
                aria-hidden="true"
                className={`pointer-events-none size-[28px] ${rating >= value ? 'fill-current' : ''}`}
              />
            </label>
          ))}
        </div>
        {rating > 0 && <p className="mt-2 text-caption">{label(rating)}</p>}
        {missing && (
          <p id={`${id}-error`} role="alert" className="mt-2 text-destructive">
            {t('pleaseSelectRating')}
          </p>
        )}
      </fieldset>
      <div className="space-y-2">
        <label htmlFor={`${id}-title`} className="block font-semibold">
          {t('reviewTitle')}
        </label>
        <Input
          id={`${id}-title`}
          dir="auto"
          disabled={pending}
          maxLength={100}
          value={title}
          onChange={event => setTitle(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <label htmlFor={`${id}-body`} className="block font-semibold">
          {t('reviewBody')}
        </label>
        <textarea
          id={`${id}-body`}
          dir="auto"
          className={textArea}
          rows={4}
          disabled={pending}
          maxLength={1000}
          value={body}
          onChange={event => setBody(event.target.value)}
        />
      </div>
      <p className="text-caption text-muted-foreground">{t('reviewInfo')}</p>
      {error && <SubmissionError kind="reviews" code={error} />}
      <Button type="submit" className="max-w-full" disabled={!ready || pending}>
        {t(pending ? 'submitting' : 'submitReview')}
      </Button>
    </form>
  );
}

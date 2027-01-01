import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { contentLang } from '@/lib/persian-text';
import { factNames, hasDraftContact } from '@/lib/product-fields';
import type { DraftActions, DraftField } from '@/lib/product-input';
import type { ListingSuggestions } from '@/lib/listing-draft';

const endpoint = '/api/seller/listing-draft';
const order: DraftField[] = [
  'title',
  'description',
  'category',
  ...factNames,
  'tags',
];
type Copy = { title: string; description: string };
// The opposite side of each toggle survives replacement of the draft.
type FieldHistory = { draftId: string; applied: boolean; value: string };
export type DraftReview = ListingSuggestions & {
  source: Copy;
  previous: Partial<Record<DraftField, string>>;
  actions: DraftActions;
};

export function ListingDraft({
  userId,
  productId,
  values,
  photos,
  categories,
  disabled,
  review,
  setReview,
  change,
}: {
  userId: string;
  productId?: string;
  values: Copy & Partial<Record<DraftField, string>>;
  photos: string[];
  categories: { slug: string; label: string }[];
  disabled: boolean;
  review?: DraftReview;
  setReview: (review: DraftReview) => void;
  change: (key: DraftField, value: string) => void;
}) {
  const t = useTranslations('seller.draft');
  const seller = useTranslations('seller');
  const details = useTranslations('productFacts');
  const locale = useLocale();
  const [enabled, setEnabled] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState('');
  const [photoError, setPhotoError] = useState(false);
  const [history, setHistory] = useState<
    Partial<Record<DraftField, FieldHistory>>
  >({});
  const active = useRef<AbortController | null>(null);
  const askButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      try {
        const response = await fetch(endpoint, { signal, cache: 'no-store' });
        if (
          response.ok &&
          (await response.json()).enabled === true &&
          !signal.aborted
        )
          setEnabled(true);
      } catch {
        // The regular form is complete even when availability is unknown.
      }
    }
    void check();
    return () => {
      controller.abort();
      active.current?.abort();
      active.current = null;
    };
  }, []);

  if (!enabled) return null;

  const earlier =
    review &&
    (['title', 'description'] as const).some(key => {
      // Applying the suggested copy alone isn't a change to the source.
      const applied =
        review.actions[key] === 'use' && values[key] === review.fields[key];
      return (
        review.source[key] !== (applied ? review.previous[key] : values[key])
      );
    });

  function label(key: DraftField) {
    switch (key) {
      case 'title':
        return seller('productTitle');
      case 'description':
        return seller('productDescription');
      case 'category':
        return seller('category');
      case 'tags':
        return seller('productTags');
      default:
        return details(key);
    }
  }

  function failureMessage(status: number, error?: string) {
    if (error === 'CONTACT_DETAILS') return t('contact');
    if (error === 'PHOTO_UNAVAILABLE') return t('photoError');
    if (error === 'TIMEOUT') return t('timeout');
    if (status === 429) return seller('tryLater');
    if (status === 401 || status === 403) return seller('notAllowed');
    if (status === 404) return seller('productMissing');
    if (status === 400) return t('invalid');
    return t('failed');
  }

  async function ask(textOnly = false) {
    if (disabled || active.current) return;
    const { title, description } = values;
    if (hasDraftContact(title, description)) {
      setMessage(t('contact'));
      return;
    }
    if (title.trim().length + description.trim().length < 10) {
      setMessage(t('minimum'));
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setWaiting(true);
    setMessage(t('waiting'));
    const timer = window.setTimeout(() => controller.abort(), 110_000);
    const { signal } = controller;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          expectedUserId: userId,
          productId,
          name: title,
          description,
          photos: textOnly ? [] : photos.slice(0, 2),
        }),
      });
      const result = await response.json().catch(() => null);
      signal.throwIfAborted();
      if (!response.ok) {
        setPhotoError(result?.error === 'PHOTO_UNAVAILABLE');
        setMessage(failureMessage(response.status, result?.error));
        return;
      }
      if (
        !result?.draftId ||
        !result.fields ||
        !Array.isArray(result.photoTips)
      ) {
        setMessage(t('failed'));
        return;
      }
      setReview({
        draftId: result.draftId,
        fields: result.fields,
        photoTips: result.photoTips,
        source: { title, description },
        previous: {},
        actions: {},
      });
      setPhotoError(false);
      setMessage(t('ready'));
    } catch {
      if (active.current === controller)
        setMessage(t(signal.aborted ? 'timeout' : 'offline'));
    } finally {
      window.clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setWaiting(false);
        if (document.activeElement === cancelButton.current)
          askButton.current?.focus();
      }
    }
  }

  function cancel() {
    active.current?.abort();
    active.current = null;
    setWaiting(false);
    setMessage(t('cancelled'));
    askButton.current?.focus();
  }

  function toggle(
    key: DraftField,
    value: string,
    draftId: string,
    undo: boolean
  ) {
    if (!review) return;
    const current = values[key] ?? '';
    const prior = history[key];
    setHistory({
      ...history,
      [key]: {
        draftId,
        applied: !undo,
        value: !undo && prior?.applied ? prior.value : current,
      },
    });
    if (draftId === review.draftId)
      setReview({
        ...review,
        previous: { ...review.previous, [key]: current },
        actions: { ...review.actions, [key]: undo ? 'undo' : 'use' },
      });
    change(key, value);
    setMessage(t(undo ? 'restored' : 'applied', { field: label(key) }));
  }

  function display(key: DraftField, value: string) {
    const text =
      key === 'category'
        ? categories.find(c => c.slug === value)?.label
        : value;
    return text ? (
      <p
        dir="auto"
        lang={contentLang(text, locale)}
        className="whitespace-pre-wrap"
      >
        {text}
      </p>
    ) : (
      <p className="text-muted-foreground">{t('empty')}</p>
    );
  }

  return (
    <section
      aria-label={t('heading')}
      className="min-w-0 space-y-3 rounded-panel border bg-muted p-3 wrap-anywhere sm:p-5"
    >
      <h2 className="font-bold">{t('heading')}</h2>
      <p id="draft-disclosure">{t('disclosure')}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          ref={askButton}
          className="min-w-0 max-w-full"
          aria-describedby="draft-disclosure"
          disabled={disabled}
          aria-disabled={waiting}
          onClick={() => void ask()}
        >
          {t('ask')}
        </Button>
        {photoError && (
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            aria-disabled={waiting}
            className="min-w-0 max-w-full"
            onClick={() => {
              askButton.current?.focus();
              void ask(true);
            }}
          >
            {t('textOnly')}
          </Button>
        )}
        {waiting && (
          <Button
            type="button"
            variant="outline"
            ref={cancelButton}
            className="min-w-0 max-w-full"
            onClick={cancel}
          >
            {t('cancel')}
          </Button>
        )}
      </div>
      <p
        role="status"
        aria-atomic="true"
        className="font-semibold empty:sr-only"
      >
        {message}
      </p>
      {earlier && <p role="status">{t('earlier')}</p>}
      {review &&
        order.map(key => {
          if (key === 'tags' && locale !== 'fa') return null;
          const prior = history[key];
          const suggested = review.fields[key];
          const suggestion =
            key === 'category' && !categories.some(c => c.slug === suggested)
              ? undefined
              : suggested;
          // Nothing to decide when the form already says the same.
          if (!prior && (!suggestion || suggestion === values[key]))
            return null;
          const same = prior?.draftId === review.draftId;
          const redo = prior && !prior.applied && (same || !suggestion);
          const preview = redo ? prior.value : (suggestion ?? prior?.value);
          const caption =
            redo && preview !== suggestion
              ? 'yourVersion'
              : suggestion
                ? 'suggestion'
                : 'original';
          function action(
            verb: 'use' | 'undo' | 'restoreEdit',
            value: string,
            draftId: string
          ) {
            return (
              <Button
                key={draftId}
                type="button"
                variant="outline"
                size="sm"
                className="min-w-0 max-w-full"
                disabled={disabled || waiting}
                onClick={() => toggle(key, value, draftId, verb === 'undo')}
              >
                {t(verb)}
                <span className="sr-only"> {label(key)}</span>
              </Button>
            );
          }
          return (
            <div key={key} className="min-w-0 space-y-2 border-t pt-3">
              <h3 className="font-bold">{label(key)}</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="text-caption font-semibold text-muted-foreground">
                    {t('current')}
                  </p>
                  {display(key, values[key] ?? '')}
                </div>
                <div className="min-w-0">
                  <p className="text-caption font-semibold text-muted-foreground">
                    {t(caption)}
                  </p>
                  {display(key, preview ?? '')}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {suggestion &&
                  !same &&
                  action('use', suggestion, review.draftId)}
                {prior &&
                  action(
                    prior.applied ? 'undo' : redo ? 'use' : 'restoreEdit',
                    prior.value,
                    prior.draftId
                  )}
              </div>
            </div>
          );
        })}
      {!!review?.photoTips.length && (
        <div className="space-y-2 border-t pt-3">
          <h3 className="font-bold">{t('tips')}</h3>
          <ul lang="fa" dir="rtl" className="list-disc space-y-1 ps-5">
            {review.photoTips.map((tip, index) => (
              <li key={index}>{tip}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

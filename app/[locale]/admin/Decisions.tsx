'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/checkout/PurchasePage';
import type { Work } from '@/lib/operator-work';

type Target =
  | {
      kind: 'maker';
      id: string;
      updatedAt: string;
      user: { updatedAt: string };
    }
  | { kind: 'moderation'; id: string; revision: number }
  | {
      kind: 'reviews' | 'returns';
      id: string;
      status: string;
      updatedAt: string;
    };
type Intent = { target: Target; action: string; note: string };

async function submit({ target, action, note }: Intent, locale: string) {
  const { id, kind } = target;
  const form = new FormData();
  if (kind === 'moderation') {
    form.set('productId', id);
    form.set('revision', String(target.revision));
    form.set('decision', action);
    form.set('reason', action === 'reject' ? note : '');
  }
  const url =
    kind === 'moderation'
      ? '/api/admin/work?locale=' + locale
      : kind === 'maker'
        ? '/api/admin/sellers/verify'
        : `/api/admin/${kind}/${encodeURIComponent(id)}/status`;
  try {
    const res = await fetch(url, {
      method: kind === 'reviews' || kind === 'returns' ? 'PATCH' : 'POST',
      signal: AbortSignal.timeout(20_000),
      headers:
        kind === 'moderation' ? {} : { 'Content-Type': 'application/json' },
      body:
        kind === 'moderation'
          ? form
          : JSON.stringify(
              kind === 'maker'
                ? {
                    sellerId: id,
                    action,
                    message: note,
                    expectedUpdatedAt: target.updatedAt,
                    expectedUserUpdatedAt: target.user.updatedAt,
                  }
                : {
                    status: action,
                    expectedStatus: target.status,
                    expectedUpdatedAt: target.updatedAt,
                  }
            ),
    });
    if (res.status === 403 || res.status === 401) return 'denied';
    if (res.status === 429) return 'later';
    if (res.status === 400) return 'invalid';
    if (res.status === 409 || res.status === 404) return 'changed';
    if (res.ok) {
      const data = await res.json();
      if (kind === 'maker' && data.success && data.seller.id === id)
        return data.emailSent ? 'saved' : 'emailFailed';
      if (
        kind === 'moderation' &&
        data.result === (action === 'reject' ? 'rejected' : 'approved')
      )
        return 'saved';
      if (data.id === id && data.status === action) return 'saved';
    }
  } catch {
    // The transaction could have committed before the response disappeared.
  }
  return 'unknown';
}
type Outcome = Awaited<ReturnType<typeof submit>>;
type Attempt = Intent & { result: Outcome };

function observed(work: Work | null) {
  if (!work || work.queue === 'sellers') return null;
  if (work.queue === 'maker')
    return {
      status: work.verified ? 'APPROVED' : 'PENDING',
      stamp: work.updatedAt + ':' + work.user.updatedAt,
    };
  return work.target;
}
function matches(target: Target, current: ReturnType<typeof observed>) {
  if (!current) return false;
  if (target.kind === 'moderation')
    return (
      current.status === 'REVIEW' && current.stamp === String(target.revision)
    );
  if (target.kind === 'maker')
    return current.stamp === target.updatedAt + ':' + target.user.updatedAt;
  return current.stamp === target.updatedAt && target.status === current.status;
}

export function useDecisions(initial: Work) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const router = useRouter();
  const [work, setWork] = useState<Work | null>(initial);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<Attempt | null>(null);
  const [feedback, setFeedback] = useState<{
    text: string;
    status?: string;
    warning: boolean;
    previous?: string;
    invalidField?: string;
  } | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (feedback?.invalidField)
      document.getElementById('note-' + feedback.invalidField)?.focus();
    else if (feedback) feedbackRef.current?.focus();
  }, [feedback]);

  async function reconcile(attempt: Attempt) {
    const { target, result, note, action } = attempt;
    const { kind, id } = target;
    const params = new URLSearchParams({
      queue: kind === 'maker' ? 'sellers' : kind,
      locale,
      id,
    });
    if (work && work.queue !== 'maker') {
      params.set('page', String(work.current));
      params.set('status', work.status);
    }
    try {
      const response = await fetch('/api/admin/work?' + params, {
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!mounted.current) return;
      const fresh: Work | null = data.work;
      if (
        data.id !== id ||
        (fresh === null ? kind !== 'maker' : fresh.queue !== kind) ||
        (fresh?.queue === 'maker' && fresh.id !== id)
      )
        throw Error();
      const current = observed(fresh);
      const same = matches(target, current);
      const saved = result === 'saved' || result === 'emailFailed';
      const message =
        result === 'emailFailed'
          ? 'emailFailed'
          : saved
            ? kind === 'moderation' && action === 'reject'
              ? 'moderationRejected'
              : 'saved'
            : result === 'unknown' && same
              ? 'unchanged'
              : kind === 'moderation'
                ? 'moderationChanged'
                : 'changed';
      const statusKey = `${kind}Status.${current?.status}`;
      const status = !current
        ? t('missing')
        : t.has(statusKey)
          ? t(statusKey)
          : '';
      const reminder =
        kind === 'returns' && current?.status === 'RECEIVED'
          ? t('outside')
          : '';
      setFeedback({
        text: t(message),
        status: [status, reminder].filter(Boolean).join(' '),
        warning: result !== 'saved',
        previous: !saved && !same ? note : undefined,
      });
      if (saved || !same) setDrafts(prev => ({ ...prev, [id]: '' }));
      setRetry(null);
      setWork(fresh);
      if (
        fresh &&
        fresh.queue !== 'maker' &&
        work &&
        work.queue !== 'maker' &&
        fresh.current !== work.current
      ) {
        const url = new URL(window.location.href);
        if (fresh.current === 1) url.searchParams.delete('page');
        else url.searchParams.set('page', String(fresh.current));
        // The refreshed snapshot already includes the last page. Remounting
        // its server component here would discard feedback and unsent notes.
        window.history.replaceState(null, '', url);
      } else if (fresh) router.refresh();
    } catch {
      setRetry(attempt);
      setFeedback({ text: t('loadFailed'), warning: true });
    }
  }

  async function decide(intent?: Intent) {
    if (lock.current || !work || (retry && intent)) return;
    lock.current = true;
    setPending(true);
    setFeedback(null);
    try {
      if (retry) return await reconcile(retry);
      if (!intent) return;
      const { target, action, note } = intent;
      if (
        action === 'reject' &&
        [...note.trim()].length < (target.kind === 'maker' ? 5 : 1)
      ) {
        setFeedback({
          invalidField: target.id,
          text: t(
            target.kind === 'maker' ? 'noteRequired' : 'moderationInvalid'
          ),
          warning: true,
        });
        return;
      }
      const result = await submit(intent, locale);
      if (result === 'invalid' || result === 'denied' || result === 'later') {
        setFeedback({ text: t(result), warning: true });
        return;
      }
      await reconcile({ ...intent, result });
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  function controls(target: Target) {
    const { kind, id } = target;
    const note = drafts[id] ?? '';
    const maker = kind === 'maker';
    const disabled = pending || !!retry;
    function button(action: string, label: string, secondary = false) {
      return (
        <Button
          type="button"
          className="max-w-full"
          variant={secondary ? 'outline' : 'default'}
          disabled={disabled}
          onClick={() => void decide({ target, note, action })}
        >
          {t(label)}
        </Button>
      );
    }
    if (
      kind === 'returns' &&
      target.status !== 'REQUESTED' &&
      target.status !== 'APPROVED'
    )
      return null;
    return (
      <div className="space-y-3 border-t pt-4">
        {(maker || kind === 'moderation') && (
          <>
            <label className="block space-y-1 font-semibold">
              <span>{t(maker ? 'makerMessage' : 'moderationReason')}</span>
              <textarea
                dir="auto"
                id={'note-' + id}
                aria-invalid={feedback?.invalidField === id}
                disabled={disabled}
                maxLength={1000}
                rows={3}
                value={note}
                aria-describedby={
                  feedback?.invalidField === id
                    ? 'help-' + id + ' note-error'
                    : 'help-' + id
                }
                className="block w-full rounded-control border border-input bg-background p-2 font-normal"
                onChange={event => {
                  if (feedback?.invalidField === id) setFeedback(null);
                  setDrafts({ ...drafts, [id]: event.target.value });
                }}
              />
            </label>
            {feedback?.invalidField === id && (
              <p
                role="alert"
                id="note-error"
                className="font-semibold text-warning"
              >
                {feedback.text}
              </p>
            )}
            <p id={'help-' + id} className="text-caption text-muted-foreground">
              {t(maker ? 'notesHelp' : 'reasonHelp')}
            </p>
          </>
        )}
        <div className="flex flex-wrap gap-3">
          {kind === 'reviews' ? (
            <>
              {target.status !== 'APPROVED' && button('APPROVED', 'publish')}
              {target.status !== 'REJECTED' &&
                button('REJECTED', 'unpublish', target.status === 'PENDING')}
            </>
          ) : kind === 'returns' ? (
            <>
              {target.status === 'APPROVED'
                ? button('RECEIVED', 'markReceived')
                : button('APPROVED', 'acceptReturn')}
              {button('REJECTED', 'rejectReturn', true)}
            </>
          ) : (
            <>
              {maker
                ? button('verify', 'verify')
                : button('approve', 'approve')}
              {button('reject', 'reject', true)}
            </>
          )}
        </div>
      </div>
    );
  }
  const notice = (
    <>
      {pending && <p role="status">{t('saving')}</p>}
      {feedback && !feedback.invalidField && (
        <div ref={feedbackRef} tabIndex={-1} className="mb-4">
          {feedback.warning ? (
            <Notice>
              <p>{feedback.text}</p>
              {feedback.status && <p>{feedback.status}</p>}
              {feedback.previous && (
                <details>
                  <summary className="min-h-control cursor-pointer">
                    {t('previousInput')}
                  </summary>
                  <p dir="auto" className="whitespace-pre-wrap">
                    {feedback.previous}
                  </p>
                </details>
              )}
              {retry && (
                <Button
                  className="max-w-full"
                  variant="outline"
                  disabled={pending}
                  onClick={() => void decide()}
                >
                  {t('retry')}
                </Button>
              )}
            </Notice>
          ) : (
            <p role="status" className="font-semibold text-success">
              <span>{feedback.text}</span>{' '}
              {work?.queue !== 'maker' && feedback.status}
            </p>
          )}
        </div>
      )}
    </>
  );
  return { work, controls, notice };
}

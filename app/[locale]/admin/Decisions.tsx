'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/checkout/PurchasePage';
import type { Work } from '@/lib/operator-work';

type Target =
  | {
      kind: 'maker';
      label: string;
      status: string;
      id: string;
      updatedAt: string;
      user: { updatedAt: string };
    }
  | { kind: 'moderation'; id: string; revision: number; label: string }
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
        return data.emailSent || process.env.NEXT_PUBLIC_KK_STAGING === 'true'
          ? 'saved'
          : 'emailFailed';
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
// A retry only reads the outcome. Draft text belongs to its version alone.
type Attempt = Omit<Intent, 'note'> & {
  result: Exclude<Outcome, 'invalid' | 'denied' | 'later'>;
};

type Draft = { id: string; version: string; label: string; text: string };
type Feedback = {
  text: string;
  status?: string;
  warning: boolean;
  invalidField?: string;
  retry?: Attempt;
};

export function makerVersion(maker: {
  updatedAt: string;
  user: { updatedAt: string };
}) {
  return maker.updatedAt + ':' + maker.user.updatedAt;
}

function stamp(target: Target) {
  if (target.kind === 'moderation') return String(target.revision);
  if (target.kind === 'maker') return makerVersion(target);
  return target.updatedAt;
}

function observed(work: Work | null) {
  if (!work || work.queue === 'sellers') return null;
  if (work.queue === 'maker')
    return {
      status: work.status,
      stamp: makerVersion(work),
    };
  return work.target;
}

function matches(target: Target, current: ReturnType<typeof observed>) {
  return (
    current?.stamp === stamp(target) &&
    current.status === (target.kind === 'moderation' ? 'REVIEW' : target.status)
  );
}

async function readResult(
  target: Target,
  query: URLSearchParams,
  signal: AbortSignal
) {
  const response = await fetch('/api/admin/work?' + query, {
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw Error();
  const data = await response.json();
  const fresh: Work | null = data.work;
  if (
    data.id !== target.id ||
    (fresh === null ? target.kind !== 'maker' : fresh.queue !== target.kind) ||
    (fresh?.queue === 'maker' && fresh.id !== target.id)
  )
    throw Error();
  return fresh;
}

function resultMessage({ result, target, action }: Attempt, same: boolean) {
  if (result === 'emailFailed') return 'emailFailed';
  if (result === 'saved')
    return target.kind === 'moderation' && action === 'reject'
      ? 'moderationRejected'
      : 'saved';
  if (result === 'unknown' && same) return 'unchanged';
  return target.kind === 'moderation' ? 'moderationChanged' : 'changed';
}

export function useDecisions(initial: Work) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const [work, setWork] = useState<Work | null>(initial);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | Feedback>('idle');
  const pending = state === 'busy';
  const feedback = typeof state === 'object' ? state : null;
  const retry = feedback?.retry;
  const disabled = pending || !!retry;
  const feedbackRef = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (feedback?.invalidField)
      document.getElementById('note-' + feedback.invalidField)?.focus();
    else if (feedback) feedbackRef.current?.focus();
  }, [feedback]);

  function discard(draft: Draft) {
    setDrafts(previous => previous.filter(item => item !== draft));
  }

  function previousNote(draft: Draft, version?: string) {
    return (
      <section
        key={draft.id + ':' + draft.version}
        className="my-3 space-y-2 rounded-panel bg-warning-surface p-4 text-warning"
      >
        <p role="status">
          <bdi className="font-semibold">{draft.label}</bdi> ·{' '}
          {t(version ? 'draftChanged' : 'draftAway')}
        </p>
        <p dir="auto" className="whitespace-pre-wrap">
          {draft.text}
        </p>
        <div className="flex flex-wrap gap-2">
          {version &&
            !drafts.some(
              item => item.id === draft.id && item.version === version
            ) && (
              <Button
                variant="outline"
                disabled={disabled}
                className="max-w-full"
                onClick={() => {
                  setDrafts(previous =>
                    previous.map(item =>
                      item === draft ? { ...draft, version } : item
                    )
                  );
                  setState('idle');
                  document.getElementById('note-' + draft.id)?.focus();
                }}
              >
                {t('reuse')}
              </Button>
            )}
          <Button
            variant="outline"
            disabled={disabled}
            className="max-w-full"
            onClick={() => discard(draft)}
          >
            {t('discard')}
          </Button>
        </div>
      </section>
    );
  }

  async function reconcile(attempt: Attempt) {
    const { target, result, action } = attempt;
    const { id, kind } = target;
    const query = new URLSearchParams({
      queue: kind === 'maker' ? 'sellers' : kind,
      locale,
      id,
    });
    if (work && work.queue !== 'maker') {
      query.set('page', String(work.current));
      query.set('status', work.status);
    }
    try {
      const deadline = AbortSignal.timeout(10_000);
      let fresh = await readResult(target, query, deadline);
      // A lost response can race a still-running transaction. Read again
      // through seven seconds (past the five-second transaction timeout).
      if (result === 'unknown') {
        for (const delay of [1000, 2000, 4000]) {
          if (!matches(target, observed(fresh))) break;
          await new Promise(resolve => setTimeout(resolve, delay));
          if (!mounted.current) return;
          fresh = await readResult(target, query, deadline);
        }
      }
      if (!mounted.current) return;
      const current = observed(fresh);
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
        window.history.replaceState(null, '', url);
      }
      // The authenticated read already returned this page. Keep it mounted
      // with all drafts, including those for versions no longer on screen.
      setWork(fresh);
      if (result === 'saved' && (kind === 'maker' || action === 'reject')) {
        setDrafts(previous =>
          previous.filter(
            item => item.id !== id || item.version !== stamp(target)
          )
        );
      }
      setState({
        text: t(resultMessage(attempt, matches(target, current))),
        status: [status, reminder].filter(Boolean).join(' '),
        warning: result !== 'saved',
      });
    } catch {
      setState({ text: t('loadFailed'), warning: true, retry: attempt });
    }
  }

  async function decide(intent: Intent | Attempt) {
    if (lock.current || !work) return;
    lock.current = true;
    setState('busy');
    try {
      if ('result' in intent) return await reconcile(intent);
      const { target, action, note } = intent;
      if (
        action === 'reject' &&
        [...note.trim()].length < (target.kind === 'maker' ? 5 : 1)
      ) {
        setState({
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
        setState({ text: t(result), warning: true });
        return;
      }
      await reconcile({ target, action, result });
    } finally {
      lock.current = false;
    }
  }

  function controls(target: Target, ready = true) {
    const { kind, id } = target;
    const version = stamp(target);
    const note =
      drafts.find(item => item.id === id && item.version === version)?.text ??
      '';
    const maker = kind === 'maker';
    const refused = maker && target.status === 'REFUSED';
    function button(action: string, label: string, secondary = false) {
      return (
        <Button
          type="button"
          className="max-w-full"
          variant={secondary ? 'outline' : 'default'}
          disabled={disabled || !ready}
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
            {drafts
              .filter(item => item.id === id && item.version !== version)
              .map(item => previousNote(item, version))}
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
                  if (feedback?.invalidField === id) setState('idle');
                  const text = event.target.value;
                  const label = target.label;
                  setDrafts(previous => {
                    const other = previous.filter(
                      item => item.id !== id || item.version !== version
                    );
                    return text
                      ? [...other, { id, version, text, label }]
                      : other;
                  });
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
              {t(
                maker && process.env.NEXT_PUBLIC_KK_STAGING === 'true'
                  ? 'previewEmail'
                  : refused
                    ? 'approvalHelp'
                    : maker
                      ? 'notesHelp'
                      : 'reasonHelp'
              )}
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
              {!refused && button('reject', 'reject', true)}
            </>
          )}
        </div>
      </div>
    );
  }
  const detached = drafts.filter(draft => {
    if (work?.queue === 'maker') return work.verified;
    return (
      work?.queue !== 'moderation' ||
      !work.rows.some(row => row.id === draft.id)
    );
  });
  const notice = (
    <>
      {pending && <p role="status">{t('saving')}</p>}
      {feedback && !feedback.invalidField && (
        <div ref={feedbackRef} tabIndex={-1} className="mb-4">
          {feedback.warning ? (
            <Notice>
              <p>{feedback.text}</p>
              {feedback.status && <p>{feedback.status}</p>}
              {retry && (
                <Button
                  className="max-w-full"
                  variant="outline"
                  onClick={() => void decide(retry)}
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
      {detached.map(draft => previousNote(draft))}
    </>
  );
  return { work, controls, notice };
}

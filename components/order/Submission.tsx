'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useHydrated } from '@/lib/use-hydrated';
import { ArrowLeft } from 'lucide-react';
import { Notice } from '@/components/checkout/PurchasePage';

export function OrderHeader({ path, title }: { path: string; title: string }) {
  const t = useTranslations('afterPurchase');
  return (
    <header className="space-y-4">
      <Link
        href={path}
        prefetch={false}
        className="inline-flex min-h-control max-w-full items-center gap-2 font-semibold text-primary underline underline-offset-4"
      >
        <ArrowLeft
          aria-hidden="true"
          className="size-5 shrink-0 rtl:rotate-180"
        />
        {t('backToOrder')}
      </Link>
      <h1 className="text-section font-extrabold">{title}</h1>
    </header>
  );
}

export const textArea =
  'block w-full min-w-0 resize-y rounded-control border border-input bg-background px-3 py-2 text-reading aria-invalid:border-destructive';

export function Confirmation({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      role="status"
      tabIndex={-1}
      className="space-y-2 rounded-panel bg-success-surface p-4 text-success"
    >
      {children}
    </div>
  );
}

// Unlike a submission error, a different draft accompanies a focused receipt.
export function DraftNotice({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="space-y-2 rounded-panel bg-warning-surface p-4 text-warning"
    >
      {children}
    </div>
  );
}

export function SubmissionError({
  code,
  kind,
}: {
  code: string;
  kind: 'returns' | 'reviews';
}) {
  const t = useTranslations('afterPurchase');
  const form = useTranslations(kind);
  const returns = useTranslations('returns');
  const locale = useLocale();
  return (
    <Notice>
      {code === 'delivery_unconfirmed' ? (
        <>
          <p>{returns('deliveryUnconfirmed')}</p>
          <Link
            className="inline-flex min-h-control items-center underline"
            href={`/${locale}/contact`}
          >
            {returns('contactSupport')}
          </Link>
        </>
      ) : (
        <p>
          {code === 'expired'
            ? form('expired')
            : code === 'unknown'
              ? t('unknown')
              : code === 'unauthorized'
                ? t('signIn')
                : code === 'invalid'
                  ? t('invalid')
                  : t('unavailable')}
        </p>
      )}
    </Notice>
  );
}

// A timeout, a lost response or a conflicting insert can all follow a
// successful write. Never infer which text was saved from the draft alone.
export function useSubmission<T>(kind: 'returns' | 'reviews', itemId: string) {
  const router = useRouter();
  const ready = useHydrated();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<T | null>(null);
  const [errors, setErrors] = useState(new Map<string, string>());
  const error = errors.get(itemId);

  function setError(code: string) {
    setErrors(previous => new Map(previous).set(itemId, code));
  }

  function confirm(row: T) {
    setSaved(row);
    // Invalidate the order in Back history on both direct and recovered saves.
    router.refresh();
  }

  async function send(
    data: object,
    checkUrl: string,
    matches: (row: T) => boolean
  ) {
    if (!ready || inFlight.current || saved) return;
    inFlight.current = true;
    setPending(true);
    try {
      const response = await fetch(`/api/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(20000),
      }).catch(() => null);
      if (response?.status === 201) {
        const row = await response.json().catch(() => null);
        if (row && matches(row)) {
          confirm(row);
          return;
        }
      } else if (
        response &&
        error !== 'unknown' &&
        [400, 401, 403, 404].includes(response.status)
      ) {
        const result = await response.json();
        setError(result.code || 'unavailable');
        return;
      }

      const check = await fetch(checkUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (check.ok) {
        const body = await check.json();
        const stored = (body[kind] as T[]).find(matches);
        if (stored) {
          confirm(stored);
          return;
        }
      }
      setError('unknown');
    } catch {
      setError('unknown');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return { ready, pending, saved, error: pending ? undefined : error, send };
}

'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { badgeVariants } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { contentLang } from '@/lib/persian-text';
import { displayDigits } from '@/lib/digits';

const labels = {
  PENDING: 'eligibility_pending',
  APPROVED: 'eligibility_approved',
  REVIEW: 'eligibility_review',
  REJECTED: 'eligibility_rejected',
} as const;

function reviewNotes(value: string | null, locale: string) {
  if (!value) return [];
  let text = value;
  if (value.trim().startsWith('{')) {
    try {
      const notes = JSON.parse(value);
      const localized = notes[locale] || notes.fa || notes.en;
      if (typeof localized !== 'string') return [];
      text = localized;
    } catch {
      // Older reviews and operator notes are free text.
    }
  }
  return text
    .split(/[;؛•\n]/)
    .map(line => displayDigits(line.trim(), locale))
    .filter(line => line && line !== '.');
}

export function ProductStatusBadge({
  id,
  status,
  reason,
  description,
}: {
  id: string;
  status: string;
  reason: string | null;
  description: string;
}) {
  const locale = useLocale();
  const t = useTranslations('seller');
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  useEffect(() => {
    if (status !== 'PENDING') return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await fetch(
          `/api/seller/products/${encodeURIComponent(id)}`,
          { signal, cache: 'no-store' }
        );
        if (!response.ok) throw new Error();
        const product = await response.json();
        if (signal.aborted) return;
        if (product.id !== id || typeof product.eligibilityStatus !== 'string')
          throw new Error();
        setFailed(false);
        if (product.eligibilityStatus !== status) {
          // Refresh the badge, public link and filtered list together.
          router.refresh();
        } else if (typeof product.eligibilityReasons === 'string') {
          setProgress(product.eligibilityReasons);
        }
      } catch {
        if (!signal.aborted) setFailed(true);
      }
      if (!signal.aborted) timer = setTimeout(poll, 3000);
    }
    timer = setTimeout(poll, 100);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [router, id, status]);

  const label = Object.hasOwn(labels, status)
    ? labels[status as keyof typeof labels]
    : 'reviewUnknown';
  const notes = reviewNotes(
    status === 'PENDING' ? (progress ?? reason) : reason,
    locale
  );
  const noteList = notes.length > 0 && (
    <ul className="list-disc space-y-1 ps-5">
      {notes.map((note, i) => (
        <li key={i}>
          <bdi lang={contentLang(note, locale)}>{note}</bdi>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-1 text-caption">
      <Dialog>
        <DialogTrigger
          className={badgeVariants({
            variant:
              status === 'REJECTED'
                ? 'destructive'
                : status === 'APPROVED'
                  ? 'success'
                  : 'secondary',
            className: 'min-h-control max-w-full underline underline-offset-4',
          })}
        >
          {t(label)}
        </DialogTrigger>
        <DialogContent
          showCloseButton={false}
          className="max-h-[90dvh] w-[calc(100%-2rem)] grid-cols-1 overflow-y-auto rounded-panel p-4 wrap-anywhere sm:rounded-panel"
        >
          <DialogTitle className="text-intro leading-normal font-bold">
            {t('productReviewStatus')}
          </DialogTitle>
          <DialogDescription className="text-reading text-foreground">
            {description}
          </DialogDescription>
          {noteList}
          <DialogClose asChild>
            <Button variant="outline">{t('close')}</Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
      <p className="text-muted-foreground">{description}</p>
      {/* A maker must see what to fix without opening anything. */}
      {status === 'REJECTED' && noteList}
      {failed && status === 'PENDING' && (
        <p role="status" className="text-warning">
          {t('pollFailed')}
        </p>
      )}
    </div>
  );
}

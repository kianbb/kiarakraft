'use client';

import { useState } from 'react';
import { Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

export function CopyOrderIdButton({ orderId }: { orderId: string }) {
  const t = useTranslations('orders');
  const [feedback, setFeedback] = useState<'copied' | 'copyFailed' | null>(
    null
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(orderId);
      setFeedback('copied');
    } catch {
      setFeedback('copyFailed');
    }
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="max-w-full gap-2 text-start"
        onClick={copy}
      >
        <Copy aria-hidden="true" className="size-4 shrink-0" />
        {t('copyId')}
      </Button>
      <span role="status" className="text-caption text-muted-foreground">
        {feedback && t(feedback)}
      </span>
    </div>
  );
}

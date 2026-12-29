'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

type Props = { orderId: string };

export default function MarkPaidButton({ orderId }: Props) {
  const router = useRouter();
  const t = useTranslations('admin');
  const [loading, setLoading] = useState(false);

  const onClick = async () => {
    if (loading) return;
    const ok = window.confirm(t('confirmOfflinePayment'));
    if (!ok) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/payments/mark-paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ orderId }),
      });
      if (res.status === 409) {
        router.refresh();
        alert(t('offlinePaymentConflict'));
        return;
      }
      if (!res.ok) {
        alert(t('updateFailed'));
        return;
      }
      router.refresh();
    } catch {
      console.error('Failed to mark payment as paid');
      alert(t('updateFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button size="sm" variant="default" onClick={onClick} disabled={loading}>
      {loading ? t('updating') : t('markAsPaid')}
    </Button>
  );
}

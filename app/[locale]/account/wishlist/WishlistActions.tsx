'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Notice } from '@/components/checkout/PurchasePage';
import { Button } from '@/components/ui/button';
import { removeFromWishlistAction } from '@/lib/actions/wishlist';

export function LoadError() {
  const t = useTranslations('wishlist');
  const cart = useTranslations('cart');
  return (
    <Notice>
      <p>{t('loadFailed')}</p>
      <Button
        className="max-w-full"
        variant="outline"
        onClick={() => window.location.reload()}
      >
        {cart('retry')}
      </Button>
    </Notice>
  );
}

export function RemoveItem({ productId }: { productId: string }) {
  const t = useTranslations('wishlist');
  const cart = useTranslations('cart');
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  function remove() {
    setFailed(false);
    startTransition(async () => {
      try {
        const result = await removeFromWishlistAction([productId]);
        if (!result.success) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  }
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="max-w-full"
        disabled={pending}
        onClick={remove}
      >
        {cart('remove')}
      </Button>
      {failed && <Notice>{t('removeFailed')}</Notice>}
    </div>
  );
}

'use client';

import { useEffect } from 'react';

const storageKey = 'kk:product-view-session';

export function FirstPartyProductView({
  productId,
  locale,
}: {
  productId: string;
  locale: 'fa' | 'en';
}) {
  useEffect(() => {
    try {
      let sessionId = sessionStorage.getItem(storageKey);
      if (!sessionId) {
        sessionId = crypto.randomUUID();
        sessionStorage.setItem(storageKey, sessionId);
      }
      void fetch('/api/products/views', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: JSON.stringify({ productId, locale, sessionId }),
      }).catch(() => {});
    } catch {
      // The browser may disable session storage.
    }
  }, [productId, locale]);

  return null;
}

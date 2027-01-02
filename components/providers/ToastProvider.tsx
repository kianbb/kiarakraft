'use client';

import { Toaster } from 'sonner';
import { useLocale } from 'next-intl';

export function ToastProvider() {
  const locale = useLocale();
  const isRTL = locale === 'fa';

  return (
    <Toaster
      position={isRTL ? 'bottom-left' : 'bottom-right'}
      dir={isRTL ? 'rtl' : 'ltr'}
      style={{ fontFamily: 'inherit' }}
      richColors
      closeButton
      theme="light"
      toastOptions={{
        style: {
          fontFamily: 'inherit',
          fontSize: 'var(--text-reading)',
          lineHeight: 'var(--leading-body)',
        },
      }}
    />
  );
}

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { NextIntlClientProvider } from 'next-intl';
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from 'next-intl/server';
import { isDesignPreviewEnabled } from '@/lib/deployment-policy';
import { inter, vazirmatn } from '@/lib/fonts';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function DesignLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  await connection();
  const { locale } = await params;
  if (!isDesignPreviewEnabled() || (locale !== 'fa' && locale !== 'en')) {
    notFound();
  }

  setRequestLocale(locale);
  const [{ common }, t] = await Promise.all([
    getMessages({ locale }),
    getTranslations({ locale, namespace: 'designPreview' }),
  ]);
  const persian = locale === 'fa';

  return (
    <html
      lang={locale}
      dir={persian ? 'rtl' : 'ltr'}
      className={`${vazirmatn.variable} ${inter.variable}`}
      data-design=""
    >
      <body
        className={`${persian ? vazirmatn.className : inter.className} bg-paper text-reading text-ink`}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:start-gutter focus:top-3 focus:z-10 focus:rounded-control focus:bg-porcelain focus:px-4 focus:py-2 focus:text-ink"
        >
          {common.skipToContent}
        </a>
        <header className="border-b border-seam">
          <div className="mx-auto max-w-page px-gutter py-5 sm:px-10">
            <span className="border-s-2 border-turquoise ps-3 text-intro font-bold">
              {t('brand')}
            </span>
          </div>
        </header>
        <NextIntlClientProvider locale={locale} messages={{ common }}>
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto max-w-page px-gutter pt-7 pb-section sm:px-10 sm:pt-12"
          >
            {children}
          </main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

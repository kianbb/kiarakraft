'use client';

import {
  NextIntlClientProvider,
  useLocale,
  useMessages,
  type AbstractIntlMessages,
} from 'next-intl';

export interface SectionLayoutProps {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}

export function SectionMessages({
  children,
  messages,
}: {
  children: React.ReactNode;
  messages: AbstractIntlMessages;
}) {
  // Nested providers replace messages. Merge here so the server only sends
  // the additional groups, even when navigating between sections.
  const locale = useLocale();
  const inherited = useMessages();
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ ...inherited, ...messages }}
    >
      {children}
    </NextIntlClientProvider>
  );
}

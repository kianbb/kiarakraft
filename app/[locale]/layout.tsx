import { contactPoint } from '@/lib/public-contact';
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from 'next-intl/server';
import { Providers } from '@/components/providers/Providers';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { StructuredData } from '@/components/seo/StructuredData';
import ServiceWorkerRegistration from '@/components/ServiceWorkerRegistration';
import PWAInstallPrompt from '@/components/PWAInstallPrompt';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { Analytics } from '@vercel/analytics/react';
// Note: We inline the Plausible script using a plain <script> for SSR visibility in HTML source
import { inter, vazirmatn } from '@/lib/fonts';
import { Metadata } from 'next';
import { isStagingDeployment } from '@/lib/deployment-policy';

interface LocaleLayoutProps {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}

// Ensure both locales are statically generated so SSR uses the right messages
export function generateStaticParams() {
  return [{ locale: 'fa' }, { locale: 'en' }];
}

export async function generateMetadata({
  params,
}: LocaleLayoutProps): Promise<Metadata> {
  const { locale } = await params;
  const staging = isStagingDeployment();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'home' });

  const canonicalUrl = `https://kiarakraft.com/${locale}`;
  const alternateUrls = {
    'fa-IR': 'https://kiarakraft.com/fa',
    'en-US': 'https://kiarakraft.com/en',
  };

  return {
    metadataBase: new URL('https://kiarakraft.com'),
    title: {
      template: `%s - ${t('hero.title')}`,
      default: `${t('hero.title')} - ${t('hero.subtitle')}`,
    },
    description: t('hero.description'),
    keywords:
      locale === 'fa'
        ? 'محصولات دست‌ساز ایرانی، صنایع دستی، بازار آنلاین، هنرمندان ایرانی، کیارا کرفت، سرامیک، نساجی، جواهرات، صنایع چوبی'
        : 'Iranian handmade, handcrafted products, online marketplace, Iranian artisans, Kiara Kraft, ceramics, textiles, jewelry, woodwork',
    authors: [{ name: 'Kiara Kraft' }],
    creator: 'Kiara Kraft',
    publisher: 'Kiara Kraft',
    formatDetection: {
      email: false,
      address: false,
      telephone: false,
    },
    alternates: {
      canonical: canonicalUrl,
      languages: alternateUrls,
    },
    robots: {
      index: !staging,
      follow: !staging,
      googleBot: {
        index: !staging,
        follow: !staging,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    verification: {
      // Add these when ready for production
      // google: 'your-google-site-verification-code',
      // yandex: 'your-yandex-verification-code',
    },
    openGraph: {
      title: `${t('hero.title')} - ${t('hero.subtitle')}`,
      description: t('hero.description'),
      url: canonicalUrl,
      siteName: t('hero.title'),
      locale: locale === 'fa' ? 'fa_IR' : 'en_US',
      alternateLocale: locale === 'fa' ? 'en_US' : 'fa_IR',
      type: 'website',
      images: [
        {
          url: '/og-image.png',
          width: 1200,
          height: 630,
          alt: t('hero.title'),
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${t('hero.title')} - ${t('hero.subtitle')}`,
      description: t('hero.description'),
      images: ['/og-image.png'],
      creator: '@kiarakraft',
      site: '@kiarakraft',
    },
    icons: {
      icon: '/favicon.ico',
      shortcut: '/favicon-16x16.png',
      apple: '/apple-touch-icon.png',
    },
    manifest: '/manifest.webmanifest',
  };
}

export default async function LocaleLayout({
  children,
  params,
}: LocaleLayoutProps) {
  const { locale } = await params;
  const staging = isStagingDeployment();
  setRequestLocale(locale);
  const { common, navigation, auth, product, info, shop } = await getMessages({
    locale,
  });
  const seller = await getTranslations({ locale, namespace: 'seller' });
  const t = await getTranslations({ locale, namespace: 'home' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });

  // Structured data for the organization
  const organizationStructuredData = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: t('hero.title'),
    description: t('hero.description'),
    url: `https://kiarakraft.com/${locale}`,
    logo: 'https://kiarakraft.com/logo.png',
    sameAs: [
      'https://instagram.com/kiarakraft',
      'https://facebook.com/kiarakraft',
      'https://twitter.com/kiarakraft',
    ],
    contactPoint: contactPoint(),
  };

  // WebSite structured data
  const websiteStructuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: t('hero.title'),
    url: `https://kiarakraft.com/${locale}`,
    description: t('hero.description'),
    inLanguage: locale === 'fa' ? 'fa-IR' : 'en-US',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `https://kiarakraft.com/${locale}/explore?search={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };

  const fontClass = locale === 'fa' ? vazirmatn.className : inter.className;

  return (
    <html
      lang={locale}
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
      className={`${inter.variable} ${vazirmatn.variable}`}
    >
      <head>
        {/* The reset page reads the email link on the server. Strip the token
            before analytics and the language switcher read the browser URL. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if (['/fa/reset-password', '/en/reset-password'].includes(location.pathname.replace(/[/]$/, '')) && location.search) {
                const params = new URLSearchParams(location.search);
                history.replaceState(history.state, '', location.pathname);
                if (params.has('token')) {
                  const tokens = params.getAll('token');
                  try {
                    sessionStorage.removeItem('kk.resetToken');
                    if (tokens.length === 1 && tokens[0] && tokens[0].length <= 80)
                      sessionStorage.setItem('kk.resetToken', tokens[0]);
                  } catch {}
                }
              }`,
          }}
        />
        {!staging && (
          <>
            <link
              rel="preconnect"
              href="https://res.cloudinary.com"
              crossOrigin="anonymous"
            />
            <link rel="dns-prefetch" href="https://res.cloudinary.com" />
            <link
              rel="preconnect"
              href="https://plausible.io"
              crossOrigin="anonymous"
            />
            <link rel="dns-prefetch" href="https://plausible.io" />
          </>
        )}
        {!staging && process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN ? (
          <script
            defer
            data-domain={process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN}
            src="https://plausible.io/js/script.js"
          ></script>
        ) : null}
      </head>
      <body className={fontClass}>
        <Providers
          messages={{ common, navigation, auth, product, info, shop }}
          locale={locale}
        >
          <ServiceWorkerRegistration />
          {!staging && (
            <>
              <SpeedInsights />
              <Analytics />
              <StructuredData data={organizationStructuredData} />
              <StructuredData data={websiteStructuredData} />
            </>
          )}
          <div className="min-h-screen bg-background">
            <a href="#main-content" className="skip-link">
              {tCommon('skipToContent')}
            </a>
            {staging && (
              <p className="bg-primary px-gutter py-1.5 text-center text-sm font-semibold leading-6 text-primary-foreground text-balance">
                {t('preview')}
              </p>
            )}
            <Navbar shopDetails={seller('shopDetails')} />
            <main id="main-content" className="flex-1">
              {children}
            </main>
            <Footer />
            <PWAInstallPrompt />
          </div>
        </Providers>
        {/* Plausible script is injected in <head> above for SSR visibility */}
      </body>
    </html>
  );
}

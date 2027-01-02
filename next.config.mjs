import createNextIntlPlugin from 'next-intl/plugin';
import { withSentryConfig } from '@sentry/nextjs/config';

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');
const isStaging =
  process.env.KK_DEPLOYMENT_MODE === 'staging' ||
  process.env.VERCEL_ENV === 'preview';
const sentryAllowed = !isStaging && process.env.KK_ISOLATED !== '1';
// Safari applies upgrade-insecure-requests to http://127.0.0.1 as well and then
// blocks every stylesheet. Only the isolated local setup leaves it out.
const isLocalOnly = process.env.KK_ISOLATED === '1' && !process.env.VERCEL;
const upgradeRequests = isLocalOnly ? '' : ' upgrade-insecure-requests;';
const browserDsn = sentryAllowed ? process.env.NEXT_PUBLIC_SENTRY_DSN : '';

let sentryOrigin = '';
if (browserDsn) {
  try {
    const url = new URL(browserDsn);
    if (
      url.protocol === 'https:' &&
      /^[a-z0-9.-]+$/i.test(url.hostname) &&
      url.username &&
      !url.password
    ) {
      sentryOrigin = url.origin;
    }
  } catch {
    // An invalid DSN must not alter the content security policy.
  }
}

// Build a CSP string. Start with Report-Only, then enforce after verification.
const makeCsp = () => {
  const PLAUSIBLE = 'https://plausible.io';
  const CLOUDINARY_IMG = 'https://res.cloudinary.com';
  const CLOUDINARY_API = 'https://api.cloudinary.com';
  const UNSPLASH = 'https://images.unsplash.com';
  const PICSUM = 'https://picsum.photos';

  if (isStaging)
    return `default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; manifest-src 'self'; worker-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self';${upgradeRequests}`;

  const policy = `
    default-src 'self';
    script-src 'self' 'unsafe-inline' ${PLAUSIBLE};
    connect-src 'self' ${PLAUSIBLE} ${CLOUDINARY_API}${sentryOrigin ? ` ${sentryOrigin}` : ''};
    img-src 'self' data: blob: ${UNSPLASH} ${PICSUM} ${CLOUDINARY_IMG};
    style-src 'self' 'unsafe-inline';
    font-src 'self' data:;
    manifest-src 'self';
    worker-src 'self';
    frame-ancestors 'self';
    base-uri 'self';
    form-action 'self';${upgradeRequests}
  `;
  return policy.replace(/\s{2,}/g, ' ').trim();
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    NEXT_PUBLIC_KK_STAGING: String(isStaging),
    NEXT_PUBLIC_SENTRY_DSN: sentryOrigin ? browserDsn : '',
  },
  images: {
    remotePatterns: isStaging
      ? []
      : [
          {
            protocol: 'https',
            hostname: 'images.unsplash.com',
          },
          {
            protocol: 'https',
            hostname: 'picsum.photos',
          },
          {
            protocol: 'https',
            hostname: 'res.cloudinary.com',
          },
        ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    qualities: [70, 75, 80, 85, 90, 95, 100], // Add configured qualities
    minimumCacheTTL: 60 * 60 * 24 * 30, // 30 days
    dangerouslyAllowSVG: false,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  poweredByHeader: false,
  reactCompiler: true,
  experimental: {
    // Resolve unmatched URLs before a localized loading boundary can stream a 200.
    globalNotFound: true,
    serverActions: {
      bodySizeLimit: '2mb', // Limit server action body size
    },
  },
  // Dotted URLs can skip the locale proxy. After serving real files, keep
  // unsupported prefixes out of [locale] and let the global 404 render.
  rewrites: async () => ({
    afterFiles: [
      {
        source: '/:prefix((?!fa/|en/|api/|_next/)[^/]+)/:path+',
        destination: '/fa/404',
      },
    ],
  }),
  headers: async () => [
    ...(isStaging
      ? [
          {
            source: '/:path*',
            headers: [
              { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
            ],
          },
        ]
      : []),
    {
      source: '/:path*',
      headers: [
        {
          key: 'X-DNS-Prefetch-Control',
          value: 'on',
        },
        {
          key: 'X-Frame-Options',
          value: 'DENY',
        },
        {
          key: 'X-Content-Type-Options',
          value: 'nosniff',
        },
        {
          key: 'Referrer-Policy',
          value: 'origin-when-cross-origin',
        },
        // Enforced CSP (switched from Report-Only after validation)
        {
          key: 'Content-Security-Policy',
          value: makeCsp(),
        },
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=31536000; includeSubDomains; preload',
        },
        // Additional security headers for defense in depth
        {
          key: 'Permissions-Policy',
          value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
        },
        {
          key: 'X-Permitted-Cross-Domain-Policies',
          value: 'none',
        },
        {
          key: 'X-XSS-Protection',
          value: '1; mode=block',
        },
        {
          key: 'X-Download-Options',
          value: 'noopen',
        },
      ],
    },
    {
      // APIs return account/order data as well as public catalog data. Default
      // all of them to private storage until a public cache is explicitly designed.
      source: '/api/:path*',
      headers: [
        { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
      ],
    },
    {
      source: '/static/:path*',
      headers: [
        {
          key: 'Cache-Control',
          value: 'public, max-age=31536000, immutable',
        },
      ],
    },
    {
      source: '/sw.js',
      headers: [
        {
          key: 'Content-Type',
          value: 'application/javascript',
        },
        {
          key: 'Service-Worker-Allowed',
          value: '/',
        },
        {
          key: 'Cache-Control',
          value: 'no-cache, no-store, must-revalidate',
        },
      ],
    },
    {
      source: '/manifest.webmanifest',
      headers: [
        {
          key: 'Content-Type',
          value: 'application/manifest+json',
        },
      ],
    },
  ],
};

const config = withNextIntl(nextConfig);
export default sentryAllowed && (process.env.SENTRY_DSN || sentryOrigin)
  ? withSentryConfig(config, {
      telemetry: false,
      sourcemaps: { disable: true },
      release: { create: false, finalize: false },
    })
  : config;

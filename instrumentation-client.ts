import * as Sentry from '@sentry/nextjs';
import {
  redactTelemetrySpan,
  telemetryPrivacyOptions,
} from './lib/telemetry-policy';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn && process.env.NEXT_PUBLIC_KK_STAGING !== 'true') {
  Sentry.init({
    ...telemetryPrivacyOptions,
    dsn,
    tracesSampleRate: 0.1,
    beforeSendSpan: Sentry.withStaticSpan(redactTelemetrySpan),
    integrations: defaults =>
      defaults.filter(({ name }) => name !== 'BrowserSession'),
    initialScope: { tags: { component: 'client' } },
    ignoreErrors: [
      'Non-Error promise rejection captured',
      'ResizeObserver loop limit exceeded',
      'NetworkError',
      'Failed to fetch',
      'ChunkLoadError',
      'Loading chunk',
    ],
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

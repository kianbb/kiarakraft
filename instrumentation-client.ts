import { startClientTelemetry } from './lib/client-telemetry';

export { onRouterTransitionStart } from './lib/client-telemetry';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn && process.env.NEXT_PUBLIC_KK_STAGING !== 'true') {
  startClientTelemetry(async () => {
    const [Sentry, { redactTelemetrySpan, telemetryPrivacyOptions }] =
      await Promise.all([
        import('@sentry/nextjs'),
        import('./lib/telemetry-policy'),
      ]);

    // Waiting for idle after load sacrifices the initial page-load trace.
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

    return {
      captureException: Sentry.captureException,
      captureRouterTransitionStart: Sentry.captureRouterTransitionStart,
    };
  });
}

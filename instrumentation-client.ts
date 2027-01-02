import { ignoreErrors, startClientTelemetry } from './lib/client-telemetry';

export { onRouterTransitionStart } from './lib/client-telemetry';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn && process.env.NEXT_PUBLIC_KK_STAGING !== 'true') {
  startClientTelemetry(async () => {
    const [Sentry, { redactTelemetrySpan, telemetryPrivacyOptions }] =
      await Promise.all([
        import('@sentry/nextjs'),
        import('./lib/telemetry-policy'),
      ]);

    Sentry.init({
      ...telemetryPrivacyOptions,
      dsn,
      tracesSampleRate: 0.1,
      beforeSendSpan: Sentry.withStaticSpan(redactTelemetrySpan),
      integrations: defaults =>
        defaults
          .filter(({ name }) => name !== 'BrowserSession')
          .map(integration =>
            // At idle the router may already have left the initial page.
            integration.name === 'BrowserTracing'
              ? Sentry.browserTracingIntegration({
                  instrumentPageLoad: false,
                  instrumentNavigation: true,
                })
              : integration
          ),
      initialScope: { tags: { component: 'client' } },
      ignoreErrors,
    });

    return {
      captureException: Sentry.captureException,
      captureRouterTransitionStart: Sentry.captureRouterTransitionStart,
    };
  });
}

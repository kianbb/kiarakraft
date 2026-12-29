import * as Sentry from '@sentry/nextjs';
import { isStagingDeployment } from './lib/deployment-policy';
import {
  redactTelemetrySpan,
  telemetryPrivacyOptions,
} from './lib/telemetry-policy';

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn && process.env.KK_ISOLATED !== '1' && !isStagingDeployment()) {
  Sentry.init({
    ...telemetryPrivacyOptions,
    dsn,
    tracesSampleRate: 0.1,
    beforeSendSpan: Sentry.withStaticSpan(redactTelemetrySpan),
    integrations: defaults => [
      ...defaults.filter(
        ({ name }) => name !== 'Http' && name !== 'ProcessSession'
      ),
      Sentry.httpIntegration({
        disableIncomingRequestSpans: true,
        sessions: false,
      }),
    ],
    initialScope: { tags: { component: 'server', runtime: 'nodejs' } },
  });
}

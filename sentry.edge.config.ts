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
    tracesSampleRate: 0.05,
    beforeSendSpan: Sentry.withStaticSpan(redactTelemetrySpan),
    initialScope: { tags: { component: 'edge', runtime: 'edge' } },
  });
}

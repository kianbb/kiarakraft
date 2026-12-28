import { safeEnvironment } from './environment.mjs';

export function browserTarget() {
  const env = safeEnvironment({ nodeEnv: 'test' });
  if (env.NEXT_URL !== env.NEXTAUTH_URL) {
    throw new Error(
      'Browser tests require the guarded app origin for KK_APP_PORT.'
    );
  }
  return { origin: env.NEXT_URL, env };
}

export async function verifyBrowserApplication(origin, kind) {
  try {
    const response = await fetch(new URL('/api/health', origin), {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    const health = await response.json();
    if (
      response.ok &&
      health.status === 'healthy' &&
      health.environment === 'production' &&
      health.isolatedLocalDatabase === kind
    ) {
      return;
    }
  } catch {
    // Report the same instructions for an absent or unsuitable listener.
  }
  throw new Error(
    `Guarded local app is unavailable at ${origin}. Run npm run build:local and npm run start:local first.`
  );
}

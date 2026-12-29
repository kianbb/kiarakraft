import { assertLocalDatabase, safeEnvironment } from './environment.mjs';

export function browserTarget() {
  const env = safeEnvironment({ kind: 'test', nodeEnv: 'test' });
  if (!env.KK_TEST_DATABASE_URL)
    throw new Error(
      'Browser tests require a configured isolated test database.'
    );
  if (env.NEXT_URL !== env.NEXTAUTH_URL) {
    throw new Error(
      'Browser tests require the guarded app origin for KK_APP_PORT.'
    );
  }
  return { origin: env.NEXT_URL, env };
}

export async function verifyBrowserApplication(origin, databaseUrl) {
  const app = new URL(origin);
  if (
    app.protocol !== 'http:' ||
    app.hostname !== '127.0.0.1' ||
    app.origin !== origin ||
    !app.port
  ) {
    throw new Error('Browser tests require the guarded loopback app origin.');
  }
  const database = assertLocalDatabase(databaseUrl, 'test');
  try {
    const response = await fetch(new URL('/api/health', app), {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    const health = await response.json();
    if (
      response.ok &&
      health.status === 'healthy' &&
      health.environment === 'production' &&
      health.isolatedLocalDatabase === 'test' &&
      health.isolatedLocalDatabasePort === database.port
    ) {
      return;
    }
  } catch {
    // Report the same instructions for an absent or unsuitable listener.
  }
  throw new Error(
    `Guarded test app is unavailable at ${origin}. Run npm run build:local:test and npm run start:local:test first.`
  );
}

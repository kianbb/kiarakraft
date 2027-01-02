import { safeEnvironment } from './environment.mjs';
import { connectLocal, verifyIdentity } from './database.mjs';
import { run } from './run.mjs';

try {
  const env = safeEnvironment({ kind: 'test', nodeEnv: 'test' });
  const client = await connectLocal(env.DATABASE_URL, 'test');
  try {
    await verifyIdentity(client, 'test');
  } finally {
    await client.end();
  }
  env.KK_TEST_DATABASE_VERIFIED = '1';
  await run(
    process.execPath,
    ['test/ai-actor-migration.integration.test.mjs'],
    env
  );
  await run(
    process.execPath,
    ['--import', 'tsx', 'test/search.partial.test.ts'],
    env
  );
  await run(
    process.execPath,
    ['--import', 'tsx', 'test/orderStock.integration.test.ts'],
    env
  );
  await run(
    process.execPath,
    [
      '--import',
      'tsx',
      'test/search.integration.test.ts',
      ...(process.argv.includes('--measure-search')
        ? ['--measure-search']
        : []),
    ],
    env
  );
  for (const file of [
    'manual-review-migration',
    'checkout',
    'fulfillment',
    'operator-work',
    'password-reset',
    'registration',
    'auth-rate-window',
    'rate-limit',
    'ai-budget',
    'ai-gateway',
    'listing-draft',
    'identity-fingerprint',
    'seller-documents',
    'seller-stats',
    'shop-details',
    'jobs',
    'events',
  ]) {
    await run(
      process.execPath,
      ['--import', 'tsx', `test/${file}.integration.test.ts`],
      env
    );
  }
  await run(
    process.execPath,
    ['--import', 'tsx', 'test/production-role.integration.mjs'],
    env
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

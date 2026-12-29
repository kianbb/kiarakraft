import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Only an explicit production release registers the daily job sweep', () => {
  const shared = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.ok(!('crons' in shared));
  const generate = (mode, target) =>
    JSON.parse(
      execFileSync(process.execPath, ['scripts/staging/vercel-config.mjs'], {
        env: { KK_DEPLOYMENT_MODE: mode, VERCEL_ENV: target },
        encoding: 'utf8',
      })
    );
  for (const [mode, target] of [
    ['staging', 'production'],
    ['staging', 'preview'],
    ['production', 'preview'],
    ['', 'production'],
    ['production', ''],
  ])
    assert.deepEqual(generate(mode, target), shared);
  assert.deepEqual(generate('production', 'production'), {
    ...shared,
    crons: [{ path: '/api/jobs/cron', schedule: '0 3 * * *' }],
  });
});

import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { safeEnvironment } from '../scripts/dev/environment.mjs';
import { connectLocal, verifyIdentity } from '../scripts/dev/database.mjs';
import { MANUAL_REVIEW } from '../lib/product-moderation';

async function run() {
  const env = safeEnvironment({ kind: 'test', nodeEnv: 'test' });
  const client = await connectLocal(env.DATABASE_URL, 'test');
  try {
    await verifyIdentity(client, 'test');
    await client.query(`CREATE TEMP TABLE "Product" (
      id text PRIMARY KEY, revision int DEFAULT 4, "eligibilityStatus" text DEFAULT 'PENDING',
      "eligibilityReasons" text, "eligibilityConfidence" int DEFAULT 50, "updatedAt" timestamp);
      CREATE TEMP TABLE "Job" (
        type "JobType", payload jsonb, "sourceRevision" int, status "JobStatus", "runAfter" timestamp
      )`);
    const targets = await client.query(`SELECT relpersistence FROM pg_class
      WHERE oid IN ('"Product"'::regclass, '"Job"'::regclass)`);
    assert.deepEqual(
      targets.rows.map(t => t.relpersistence),
      ['t', 't']
    );
    const recover = [
      'no-job',
      'failed',
      'cancelled',
      'completed',
      'stale',
      'translation',
    ];
    for (const id of [
      ...recover,
      'deferred',
      'running',
      'ordinary',
      'approved',
      'rejected',
    ]) {
      await client.query(
        'INSERT INTO "Product" (id,"eligibilityReasons","eligibilityStatus") VALUES ($1,$2,$3)',
        [
          id,
          id === 'ordinary' ? 'processing' : MANUAL_REVIEW,
          ['approved', 'rejected'].includes(id) ? id.toUpperCase() : 'PENDING',
        ]
      );
    }
    for (const [id, status] of [
      ['failed', 'FAILED'],
      ['cancelled', 'CANCELLED'],
      ['completed', 'SUCCEEDED'],
      ['stale', 'RUNNING'],
      ['translation', 'PENDING'],
      ['deferred', 'PENDING'],
      ['running', 'RUNNING'],
    ]) {
      await client.query(
        `INSERT INTO "Job" VALUES ($1,$2,$3,$4,now()+interval '1 day')`,
        [
          id === 'translation' ? 'PRODUCT_TRANSLATION' : 'PRODUCT_ASSESSMENT',
          JSON.stringify({ productId: id }),
          id === 'stale' ? 3 : 4,
          status,
        ]
      );
    }
    const sql = readFileSync(
      new URL(
        '../prisma/migrations/20261229000100_recover_manual_reviews/migration.sql',
        import.meta.url
      ),
      'utf8'
    );
    assert.equal((await client.query(sql)).rowCount, recover.length);
    assert.equal((await client.query(sql)).rowCount, 0);
    for (const row of (await client.query('SELECT * FROM "Product"')).rows) {
      const changed = recover.includes(row.id);
      assert.equal(
        row.eligibilityStatus,
        changed
          ? 'REVIEW'
          : ['approved', 'rejected'].includes(row.id)
            ? row.id.toUpperCase()
            : 'PENDING',
        row.id
      );
      assert.equal(row.eligibilityConfidence, changed ? null : 50);
      assert.equal(
        row.eligibilityReasons,
        row.id === 'ordinary' ? 'processing' : MANUAL_REVIEW
      );
      assert.equal(row.revision, 4);
    }
    console.log(
      '✓ Legacy manual review migration is idempotent and preserves scheduled and running assessments'
    );
  } finally {
    await client.end();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

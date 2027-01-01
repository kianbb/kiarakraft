import assert from 'node:assert/strict';
import type { RateLimit } from '@prisma/client';
import type { Client } from 'pg';

export function cartRateIdentifiers(ip = '127.0.0.1', userIds: string[] = []) {
  return [
    ...[...new Set(['127.0.0.1', ip])].map(
      address => `ip:${address}:/api/cart`
    ),
    ...userIds.flatMap(id => [
      `user:${id}:/api/cart:read`,
      `user:${id}:/api/cart:change`,
    ]),
  ];
}

export async function readRateLimits(db: Client, identifiers: string[]) {
  const { rows } = await db.query<RateLimit>(
    'SELECT * FROM "RateLimit" WHERE identifier=ANY($1::text[]) ORDER BY id',
    [identifiers]
  );
  return rows;
}

export async function clearRateLimits(db: Client, identifiers: string[]) {
  const { rows } = await db.query<RateLimit>(
    `WITH cleared AS (DELETE FROM "RateLimit" WHERE identifier=ANY($1::text[]) RETURNING *)
     SELECT * FROM cleared ORDER BY id`,
    [identifiers]
  );
  return rows;
}

// The caller holds the fixture lock and owns the teardown transaction.
export async function restoreRateLimits(
  db: Client,
  identifiers: string[],
  baseline: RateLimit[]
) {
  await clearRateLimits(db, identifiers);
  for (const rate of baseline) {
    await db.query(
      'INSERT INTO "RateLimit" (id, identifier, count, "resetTime", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6)',
      [
        rate.id,
        rate.identifier,
        rate.count,
        rate.resetTime,
        rate.createdAt,
        rate.updatedAt,
      ]
    );
  }
  assert.deepEqual(
    await readRateLimits(db, identifiers),
    baseline,
    'Synthetic rate limits were not restored.'
  );
}

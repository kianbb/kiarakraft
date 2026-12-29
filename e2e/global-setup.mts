import {
  browserTarget,
  verifyBrowserApplication,
} from '../scripts/dev/browser-target.mjs';
import { connectLocal, verifyIdentity } from '../scripts/dev/database.mjs';
import {
  cartRateIdentifiers,
  clearRateLimits,
  restoreRateLimits,
} from './rate-limits.mjs';

export default async function globalSetup() {
  const { origin, env } = browserTarget();
  await verifyBrowserApplication(origin, env.DATABASE_URL);
  const client = await connectLocal(env.DATABASE_URL, env.KK_DATABASE_KIND);
  try {
    await verifyIdentity(client, env.KK_DATABASE_KIND);
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext('kiarakraft-browser-fixtures')) AS locked"
    );
    if (!lock.rows[0].locked) {
      throw new Error('Another browser run is using the synthetic fixtures.');
    }
    const identifiers = cartRateIdentifiers();
    const baseline = await clearRateLimits(client, identifiers);
    return async () => {
      try {
        await client.query('BEGIN');
        await restoreRateLimits(client, identifiers, baseline);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        await client.end();
      }
    };
  } catch (error) {
    await client.end();
    throw error;
  }
}

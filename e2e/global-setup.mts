import {
  browserTarget,
  verifyBrowserApplication,
} from '../scripts/dev/browser-target.mjs';
import { connectLocal, verifyIdentity } from '../scripts/dev/database.mjs';

export default async function globalSetup() {
  const { origin, env } = browserTarget();
  await verifyBrowserApplication(origin, env.KK_DATABASE_KIND);
  const client = await connectLocal(env.DATABASE_URL, env.KK_DATABASE_KIND);
  try {
    await verifyIdentity(client, env.KK_DATABASE_KIND);
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext('kiarakraft-browser-fixtures')) AS locked"
    );
    if (!lock.rows[0].locked) {
      throw new Error('Another browser run is using the synthetic fixtures.');
    }
  } catch (error) {
    await client.end();
    throw error;
  }
  return async () => client.end();
}

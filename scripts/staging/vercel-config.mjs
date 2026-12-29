// Generate the deployment input before uploading the project. A staging
// project can also have a Vercel production target.
import { readFileSync } from 'node:fs';

const config = JSON.parse(
  readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')
);
if (
  process.env.KK_DEPLOYMENT_MODE === 'production' &&
  process.env.VERCEL_ENV === 'production'
) {
  config.crons = [{ path: '/api/jobs/cron', schedule: '0 3 * * *' }];
}
console.log(JSON.stringify(config, null, 2));

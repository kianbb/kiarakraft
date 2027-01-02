// Read-only check for a reviewed, seeded preview. Never send a credential or
// follow an external script or redirect. The database-writing suite stays local.
import assert from 'node:assert/strict';
import { checkPageWeight } from './helpers/page-weight.mjs';

assert.equal(process.env.KK_DEPLOYMENT_MODE, 'staging');
const origin = new URL(process.env.PUBLIC_APP_BASE);
assert.equal(origin.protocol, 'https:');
assert.ok(
  !origin.username &&
    !origin.password &&
    !origin.search &&
    !origin.hash &&
    origin.pathname === '/'
);
async function request(path) {
  const target = new URL(path, origin);
  assert.ok(
    target.origin === origin.origin && !target.username && !target.password
  );
  const response = await fetch(target, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
  return {
    status: response.status,
    headers: response.headers,
    text: await response.text(),
  };
}

assert.match((await request('/robots.txt')).text, /Disallow: \//);
for (const path of [
  '/sitemap.xml',
  '/sitemap/products.xml',
  '/sitemap/shops.xml',
  '/sitemap/static.xml',
]) {
  const result = await request(path);
  assert.equal(result.status, path === '/sitemap.xml' ? 200 : 404);
  assert.doesNotMatch(result.text, /<loc>/);
}
await checkPageWeight(request, true);

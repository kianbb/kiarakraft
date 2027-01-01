import assert from 'node:assert/strict';
import { returnPath } from '../lib/return-path';
import { createCanonicalRedirect } from '../lib/auth-config';

async function run() {
  for (const origin of [
    'http://127.0.0.1:3000',
    'https://market.example.invalid',
  ]) {
    assert.equal(
      returnPath('/fa/cart?count=2#total', origin),
      '/fa/cart?count=2#total'
    );
    assert.equal(returnPath(origin + '/en/seller', origin), '/en/seller');
    assert.equal(
      returnPath('/fa/' + encodeURIComponent('سفال'), origin),
      '/fa/' + encodeURIComponent('سفال')
    );
    for (const url of [
      '//other.invalid',
      '/\\other.invalid',
      'javascript:alert(1)',
      'https://other.invalid',
      'javascript%3Aalert(1)',
      '%2F%2Fother.invalid',
      '/%2fother.invalid',
      '/%5Cother.invalid',
      '/%255cother.invalid',
      '/%252Fother.invalid',
      origin + '//other.invalid',
      '/fa/..//other.invalid',
      '/fa/%2e%2e/%2fother.invalid',
      '/\t/other.invalid',
    ])
      assert.equal(returnPath(url, origin), null);
    const redirect = createCanonicalRedirect(origin);
    const context = { baseUrl: 'http://localhost:3000' };
    assert.equal(await redirect({ ...context, url: '/en' }), `${origin}/en`);
    assert.equal(
      await redirect({ ...context, url: `${origin}/fa/account` }),
      `${origin}/fa/account`
    );
    for (const url of [
      'https://other.invalid',
      '//other.invalid',
      '\\\\other.invalid',
      'javascript:alert(1)',
      'http://localhost:3000/en',
      `${origin}.other.invalid/`,
      'https://market.example.invalid@other.invalid/',
      `${origin.replace(/:\d+$/, '')}:4444/fa`,
      origin.replace('://', '://user:password@') + '/fa',
    ]) {
      assert.equal(
        await redirect({ ...context, url }),
        origin,
        `Unsafe redirect must return to the configured app origin`
      );
    }
  }
  const fallback = createCanonicalRedirect();
  assert.equal(
    await fallback({ baseUrl: 'https://app.invalid', url: '/fa' }),
    'https://app.invalid/fa'
  );
  await assert.rejects(async () =>
    createCanonicalRedirect('javascript:alert(1)')({
      baseUrl: 'https://app.invalid',
      url: '/fa',
    })
  );
  console.log(
    '✓ Auth redirects preserve configured origin and reject external destinations'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

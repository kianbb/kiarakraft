import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(
  new URL('../public/sw.js', import.meta.url),
  'utf8'
);
const origin = 'https://marketplace.invalid';

function worker() {
  let skipped = false;
  const handlers = new Map();
  const stores = new Map();
  let network = async () => new Response('public asset');
  const key = request =>
    new URL(typeof request === 'string' ? request : request.url, origin).href;
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
    open: async name => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        match: async request => store.get(key(request))?.clone(),
        put: async (request, response) =>
          store.set(key(request), response.clone()),
      };
    },
  };
  vm.runInNewContext(source, {
    self: {
      location: { origin },
      addEventListener: (name, handler) => handlers.set(name, handler),
      skipWaiting: async () => {
        skipped = true;
      },
      clients: { claim: async () => {} },
    },
    caches,
    Request,
    Response,
    URL,
    console,
    fetch: request => network(request),
  });
  return {
    caches,
    stores,
    skipped: () => skipped,
    network: fn => {
      network = fn;
    },
    async dispatch(name, properties = {}) {
      let response;
      const pending = [];
      handlers.get(name)({
        ...properties,
        waitUntil: promise => pending.push(promise),
        respondWith: promise => {
          response = promise;
        },
      });
      await Promise.all(pending);
      return response;
    },
  };
}

test('installation requires a stored offline shell before replacing v3', async () => {
  for (const response of [
    new Response('unavailable', { status: 503 }),
    new Response('private', { headers: { 'Cache-Control': 'no-store' } }),
    Response.redirect(origin + '/login'),
  ]) {
    const sw = worker();
    const previous = await sw.caches.open('kiarakraft-static-v3');
    await previous.put('/offline.html', new Response('previous shell'));
    sw.network(async () => response);
    await assert.rejects(sw.dispatch('install'));
    assert.equal(sw.skipped(), false);
    assert.equal(
      await (await previous.match('/offline.html')).text(),
      'previous shell'
    );
    assert.ok((await sw.caches.keys()).includes('kiarakraft-static-v3'));
  }
});

test('activation deletes legacy private caches while preserving unrelated caches', async () => {
  const sw = worker();
  for (const name of [
    'kiarakraft-v2',
    'kiarakraft-static-v3',
    'runtime',
    'kiarakraft-static-v4',
    'another-app',
  ]) {
    await sw.caches.open(name);
  }
  await sw.dispatch('activate');
  assert.deepEqual(await sw.caches.keys(), [
    'kiarakraft-static-v4',
    'another-app',
  ]);
});

test('API, RSC, account pages, uploads and external images never use Cache Storage', async () => {
  const sw = worker();
  for (const path of [
    '/api/account/data/export',
    '/api/orders',
    '/en/account/orders',
    '/en?_rsc=123',
    '/uploads/identity.png',
    'https://res.cloudinary.com/example/private.jpg',
  ]) {
    const request = new Request(new URL(path, origin));
    assert.equal(await sw.dispatch('fetch', { request }), undefined);
  }
  await sw.dispatch('message', {
    data: { type: 'CACHE_URLS', payload: ['/api/orders', '//other.invalid'] },
  });
  assert.equal(sw.stores.size, 0);
});

test('account switching cannot replay previous navigation content offline', async () => {
  const sw = worker();
  const request = new Request(`${origin}/en/account/orders`);
  Object.defineProperty(request, 'mode', { value: 'navigate' });
  sw.network(async () => new Response('buyer A private order'));
  assert.equal(
    await (await sw.dispatch('fetch', { request })).text(),
    'buyer A private order'
  );
  sw.network(async () => {
    throw new Error('offline after account switch');
  });
  const response = await sw.dispatch('fetch', { request });
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /buyer A/);
});

test('only allowed static responses are cached, honoring privacy directives', async () => {
  for (const control of [
    'private, max-age=60',
    'public, no-store',
    'no-cache',
    'private="Set-Cookie"',
  ]) {
    const sw = worker();
    const request = new Request(`${origin}/_next/static/chunks/app.js`);
    sw.network(
      async () =>
        new Response('must not persist', {
          headers: { 'cache-control': control },
        })
    );
    await sw.dispatch('fetch', { request });
    assert.equal([...sw.stores.values()][0].size, 0);
  }
  const sw = worker();
  const request = new Request(`${origin}/_next/static/chunks/app.js`);
  await sw.dispatch('fetch', { request });
  sw.network(async () => {
    throw new Error('offline');
  });
  assert.equal(
    await (await sw.dispatch('fetch', { request })).text(),
    'public asset'
  );
  for (const headers of [{ authorization: 'Bearer synthetic' }]) {
    assert.equal(
      await sw.dispatch('fetch', {
        request: new Request(request, { headers }),
      }),
      undefined
    );
  }
});

test('offline navigation gets the public offline shell, never a cached signed-in page', async () => {
  const sw = worker();
  await sw.dispatch('install');
  assert.equal(sw.skipped(), true);
  sw.network(async () => {
    throw new Error('offline');
  });
  const request = new Request(`${origin}/fa/seller`);
  Object.defineProperty(request, 'mode', { value: 'navigate' });
  assert.equal(
    await (await sw.dispatch('fetch', { request })).text(),
    'public asset'
  );
});

test('worker registration leaves open forms alone', () => {
  const component = readFileSync(
    new URL('../components/ServiceWorkerRegistration.tsx', import.meta.url),
    'utf8'
  );
  assert.match(component, /serviceWorker\.register\(['"]\/sw\.js['"]/);
  assert.doesNotMatch(component, /\b(?:reload|confirm|controllerchange)\b/);
});

test('the cached shell localizes and retries the failed navigation without displaying its path', async () => {
  const shell = readFileSync(
    new URL('../public/offline.html', import.meta.url),
    'utf8'
  );
  const sw = worker();
  sw.network(async () => new Response(shell));
  await sw.dispatch('install');
  sw.network(async () => {
    throw new Error('offline');
  });
  for (const [pathname, lang] of [
    ['/en/account/orders/private', 'en'],
    ['/fa/seller/private', 'fa'],
    ['/unprefixed', 'fa'],
    ['/en/offline', 'en'],
    ['/offline', 'fa'],
  ]) {
    const request = new Request(origin + pathname);
    Object.defineProperty(request, 'mode', { value: 'navigate' });
    const response = await sw.dispatch('fetch', { request });
    const html = await response.text();
    assert.equal(html, shell);
    assert.doesNotMatch(html, /private|<link|\bsrc=/i);
    const script = html.match(/<script>([\s\S]*?)<\/script\b[^>]*>/i)[1];
    let retry;
    let destination;
    const button = {
      addEventListener: (type, callback) => {
        assert.equal(type, 'click');
        retry = callback;
      },
    };
    const nodes = { button, strong: {}, h1: {}, p: {} };
    const document = {
      documentElement: { lang: 'fa', dir: 'rtl' },
      querySelector: selector => nodes[selector],
    };
    vm.runInNewContext(script, {
      document,
      location: {
        pathname,
        reload: () => {
          destination = pathname;
        },
        replace: path => {
          destination = path;
        },
      },
    });
    assert.equal(document.documentElement.lang, lang);
    assert.equal(document.documentElement.dir, lang === 'fa' ? 'rtl' : 'ltr');
    if (lang === 'en') assert.equal(button.textContent, 'Try again');
    else assert.match(html, /دوباره تلاش کنید/);
    retry();
    assert.equal(
      destination,
      pathname.endsWith('/offline') ? '/' + lang : pathname
    );
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import fa from '../locales/fa.json' with { type: 'json' };
import { checkPageWeight, publicHeadings } from './helpers/page-weight.mjs';

function response(text, type = 'text/html') {
  return { status: 200, headers: new Headers({ 'content-type': type }), text };
}

const flight = data =>
  `<script>self.__next_f.push(${JSON.stringify([1, data])})</script>`;

test('page weight adds only new Flight module chunks to the tag bytes', async t => {
  const lines = [];
  t.mock.method(console, 'log', line => lines.push(line));
  const headings = {
    ...publicHeadings(),
    '/fa': fa.home.hero.heading,
    '/fa/explore': fa.explore.title,
    '/fa/product/synthetic-ceramic-bowl': 'کاسه سفالی نمونه',
    '/fa/shop/synthetic-studio': '<bdi>Synthetic Studio</bdi>',
    '/fa/sell': fa.sell.title,
    '/fa/help': fa.help.title,
    '/fa/contact': fa.contact.title,
    '/fa/auth/login': fa.auth.login,
    '/fa/cart': fa.cart.title,
  };
  const requested = [];
  const script = 'console.log("page weight");'.repeat(100);
  // Long text is byte-counted and may look like an import on a new line.
  const text = 'متن\n9:I[10,["/_next/static/chunks/inside-text.js"],"test"]\n';
  const data = [
    `8:T${Buffer.byteLength(text).toString(16)},${text}` +
      'a:"/_next/static/chunks/shared.js"',
    'b:"/_next/static/chunks/extra.js"',
    'c:I[42,["$a","$b","/_next/static/chunks/direct.js"],"Component"]',
    'd:I[43,["$b"],"default",1]',
    'e:"/_next/static/chunks/unused.js"',
    'f:{"prefetch":"/_next/static/chunks/prefetched.js"}',
    '',
  ].join('\n');
  const split = data.indexOf('direct.js');
  await checkPageWeight(async path => {
    if (path in headings)
      return response(`<html lang="${path.slice(1, 3)}">
      <h1>${headings[path]}</h1>
      <script src="/_next/static/chunks/shared.js"></script>
      <script noModule src="/legacy.js"></script>
      <script>import("/_next/static/chunks/later.js")</script>
      ${flight(data.slice(0, split))}${flight(data.slice(split))}
    </html>`);
    requested.push(path);
    return response(script, 'application/javascript');
  });
  assert.deepEqual(requested.sort(), [
    '/_next/static/chunks/direct.js',
    '/_next/static/chunks/extra.js',
    '/_next/static/chunks/shared.js',
  ]);
  const kb = count => ((count * gzipSync(script).length) / 1024).toFixed(1);
  assert.equal(lines.length, Object.keys(headings).length);
  for (const line of lines) {
    assert.ok(line.includes(`JS ${kb(3)} KB`), line);
    assert.ok(line.includes(`tags ${kb(1)} KB`), line);
    assert.ok(line.includes(`module references ${kb(2)} KB`), line);
  }
});

test('a streamed 200 must contain the page heading and no error or not-found heading', async () => {
  const home = `<h1>${fa.home.hero.heading}</h1>`;
  for (const body of [
    `<script>const copy = "${home}"</script><h1>${fa.help.title}</h1>`,
    ...[
      fa.info.failed,
      fa.info.missing,
      fa.shop.notFound.title,
      fa.product.notFound,
    ].map(title => `${home}<div hidden id="S:0"><h1>${title}</h1></div>`),
    home + flight('f:E{"digest":"NEXT_HTTP_ERROR_FALLBACK;404"}\n'),
  ]) {
    await assert.rejects(
      checkPageWeight(async path => {
        assert.equal(path, '/fa', 'must validate before fetching scripts');
        return response(
          `<html lang="fa"><script src="/shared.js"></script>${body}</html>`
        );
      }),
      /heading|Flight error/
    );
  }
});

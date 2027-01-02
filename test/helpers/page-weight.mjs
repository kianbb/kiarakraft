import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import sanitizeHtml from 'sanitize-html';
import fa from '../../locales/fa.json' with { type: 'json' };

// Target: 200. Raise a limit only with a reason in the commit message.
const limitsKB = { default: 205, '/fa/contact': 212, '/fa/auth/login': 212 };
const headings = {
  '/fa': fa.home.hero.heading,
  '/fa/explore': fa.explore.title,
  '/fa/product/synthetic-ceramic-bowl': 'کاسه سفالی نمونه',
  '/fa/shop/synthetic-studio': 'Synthetic Studio',
  '/fa/sell': fa.sell.title,
  '/fa/help': fa.help.title,
  '/fa/contact': fa.contact.title,
  '/fa/auth/login': fa.auth.login,
  '/fa/cart': fa.cart.title,
};

// Flight normally separates rows with newlines. Long text and typed arrays
// instead have a hexadecimal byte length and can contain arbitrary newlines.
function* flightRows(data) {
  let offset = 0;
  while (offset < data.length) {
    const colon = data.indexOf(':', offset);
    assert.ok(colon >= 0, 'Incomplete Flight row');
    const id = data.toString('utf8', offset, colon);
    const start = colon + 1;
    const tag = String.fromCharCode(data[start]);
    if ('TAOobUSsLlGgMmV'.includes(tag)) {
      const comma = data.indexOf(',', start);
      assert.ok(comma >= 0, 'Missing Flight row length');
      const length = Number.parseInt(
        data.toString('ascii', start + 1, comma),
        16
      );
      offset = comma + 1 + length;
      assert.ok(offset <= data.length, 'Incomplete Flight payload');
      if (tag === 'T')
        yield [id, JSON.stringify(data.toString('utf8', comma + 1, offset))];
    } else {
      const newline = data.indexOf('\n', start);
      const end = newline < 0 ? data.length : newline;
      yield [id, data.toString('utf8', start, end)];
      offset = end + 1;
    }
  }
}

function moduleScripts(path, flight) {
  const strings = new Map();
  const sources = new Set();
  for (const [id, row] of flightRows(Buffer.concat(flight))) {
    assert.ok(!row.startsWith('E'), `Flight error on ${path}`);
    if (row.startsWith('"')) strings.set('$' + id, JSON.parse(row));
    // React preloads metadata[1] for each I (client module) row. Other
    // records can mention URLs that aren't loaded on the initial visit.
    if (!row.startsWith('I')) continue;
    const [, chunks] = JSON.parse(row.slice(1));
    assert.ok(Array.isArray(chunks), `Invalid Flight module on ${path}`);
    for (const chunk of chunks) {
      const url = strings.get(chunk) ?? chunk;
      assert.ok(
        !/^\$[a-f\d]+$/.test(url),
        `Unresolved Flight chunk ${url} on ${path}`
      );
      if (typeof url === 'string' && /\.js(?:\?|$)/.test(url))
        sources.add(url.startsWith('static/') ? '/_next/' + url : url);
    }
  }
  return sources;
}

export function firstLoadScripts(path, html) {
  const tags = new Set();
  const titles = [];
  const flight = [];
  // Collect actual headings, including streamed segments, separately from
  // dictionaries and markup in scripts. Never execute the inline scripts.
  sanitizeHtml(html, {
    allowedTags: ['h1', 'script'],
    allowedAttributes: { script: ['src', 'nomodule'] },
    nonBooleanAttributes: [],
    allowVulnerableTags: true,
    exclusiveFilter({ tag, attribs, text }) {
      if (tag === 'h1') titles.push(text.trim());
      if (tag === 'script' && !('nomodule' in attribs)) {
        if (attribs.src) tags.add(attribs.src);
        else {
          const push = /^self\.__next_f\.push\((.*)\);?$/s.exec(text.trim());
          if (push) {
            const [type, data] = JSON.parse(push[1]);
            if (type === 1) flight.push(Buffer.from(data));
            if (type === 3) flight.push(Buffer.from(data, 'base64'));
          }
        }
      }
      return true;
    },
  });
  // A late error/404 heading alongside the expected one must also fail.
  assert.deepEqual(
    titles,
    [headings[path]],
    `Unexpected page heading on ${path}`
  );
  assert.ok(tags.size, `No first-load scripts found on ${path}`);
  const modules = moduleScripts(path, flight);
  for (const src of tags) modules.delete(src);
  return { tags, modules };
}

export async function checkPageWeight(request) {
  const sizes = new Map();
  const failures = [];
  async function measure(sources) {
    let bytes = 0;
    for (const src of sources) {
      if (!sizes.has(src)) {
        const script = await request(src);
        assert.equal(script.status, 200, src);
        assert.match(script.headers.get('content-type'), /javascript/, src);
        assert.ok(script.text, `Empty script: ${src}`);
        sizes.set(src, gzipSync(script.text).length);
      }
      bytes += sizes.get(src);
    }
    return bytes;
  }

  const kb = bytes => (bytes / 1024).toFixed(1);
  for (const path of Object.keys(headings)) {
    const page = await request(path);
    assert.equal(page.status, 200, path);
    assert.match(page.headers.get('content-type'), /text\/html/, path);
    assert.match(page.text, /<html[^>]*lang="fa"/, path);
    const { tags, modules } = firstLoadScripts(path, page.text);
    const tagBytes = await measure(tags);
    const moduleBytes = await measure(modules);
    const bytes = tagBytes + moduleBytes;
    const limit = limitsKB[path] ?? limitsKB.default;
    const summary = `${path} JS ${kb(bytes)} KB (limit ${limit} KB)`;
    console.log(
      `${summary}, tags ${kb(tagBytes)} KB, additional module references ${kb(moduleBytes)} KB, HTML ${kb(gzipSync(page.text).length)} KB gzipped`
    );
    if (bytes > limit * 1024) failures.push(summary);
  }
  if (failures.length) {
    for (const [src, bytes] of sizes) console.log(`${src} ${kb(bytes)} KB`);
    assert.fail(`First-load gzip budget exceeded:\n${failures.join('\n')}`);
  }
}

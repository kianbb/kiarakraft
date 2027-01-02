import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import sanitizeHtml from 'sanitize-html';

// Target: 200. Raise a limit only with a reason in the commit message.
const limitsKB = { default: 205, '/fa/contact': 212, '/fa/auth/login': 212 };
const pages = [
  '/fa',
  '/fa/explore',
  '/fa/product/synthetic-ceramic-bowl',
  '/fa/shop/synthetic-studio',
  '/fa/sell',
  '/fa/help',
  '/fa/contact',
  '/fa/auth/login',
  '/fa/cart',
];

function firstLoadScripts(html) {
  const sources = new Set();
  // Use the HTML parser so inline Flight data and escaped markup don't count.
  sanitizeHtml(html, {
    transformTags: {
      script(tagName, attribs) {
        if (attribs.src && !('nomodule' in attribs)) sources.add(attribs.src);
        return { tagName, attribs };
      },
    },
  });
  return sources;
}

export async function checkPageWeight(request) {
  const sizes = new Map();
  const failures = [];
  for (const path of pages) {
    const page = await request(path);
    assert.equal(page.status, 200, path);
    assert.match(page.headers.get('content-type'), /text\/html/, path);
    assert.match(page.text, /<html[^>]*lang="fa"/, path);
    const sources = firstLoadScripts(page.text);
    assert.ok(sources.size, `No first-load scripts found on ${path}`);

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
    const limit = limitsKB[path] ?? limitsKB.default;
    const summary = `${path} JS ${(bytes / 1024).toFixed(1)} KB (limit ${limit} KB)`;
    console.log(
      `${summary}, HTML ${(gzipSync(page.text).length / 1024).toFixed(1)} KB gzipped`
    );
    if (bytes > limit * 1024) failures.push(summary);
  }
  if (failures.length) {
    for (const [src, bytes] of sizes)
      console.log(`${src} ${(bytes / 1024).toFixed(1)} KB`);
    assert.fail(`First-load gzip budget exceeded:\n${failures.join('\n')}`);
  }
}

import { require as tsxRequire } from 'tsx/cjs/api';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import credits from '../../app/[locale]/legal/photo-credits/credits.json' with { type: 'json' };
import { seedSamples } from '../../scripts/staging/seed-samples.mjs';

test('every sample image has an attribution and a licence', () => {
  const files = readdirSync('public/samples');
  assert.equal(files.length, 8);
  assert.deepEqual(files.sort(), Object.keys(credits).sort());
  for (const item of Object.values(credits)) {
    for (const field of ['title', 'author', 'licence'])
      assert.ok(item[field].trim());
    assert.match(
      item.pageUrl,
      /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/
    );
    assert.match(
      item.licenceUrl,
      /^https:\/\/(creativecommons\.org|commons\.wikimedia\.org)\//
    );
  }
});

test('sample setup checks both targets and the writing session, does not overwrite and is repeatable', async t => {
  const url = new URL(
    'postgresql://stage.example.invalid/preview?sslmode=require'
  );
  url.username = 'fixture';
  url.password = randomUUID();
  const password = randomUUID();
  const deploymentId = randomUUID();
  const env = {
    KK_DEPLOYMENT_MODE: 'staging',
    AUTH_URL: 'https://stage.example.invalid',
    NEXTAUTH_URL: 'https://stage.example.invalid',
    PUBLIC_APP_BASE: 'https://stage.example.invalid',
    NEXTAUTH_SECRET: randomUUID(),
    KK_STAGING_DATABASE_NAME: 'preview',
    KK_STAGING_DATABASE_HOST: url.hostname,
    KK_STAGING_DIRECT_HOST: 'direct.example.invalid',
    KK_STAGING_DATABASE_ID: deploymentId,
    DATABASE_URL: url.href,
    DIRECT_URL: url.href.replace(url.hostname, 'direct.example.invalid'),
    KK_SAMPLE_OPERATOR_EMAIL: 'operator@example.invalid',
    KK_SAMPLE_OPERATOR_PASSWORD: password,
  };
  // Only the in-memory client sees this synthetic configuration.
  const saved = process.env;
  process.env = { ...env };
  t.after(() => {
    process.env = saved;
  });
  const tables = {};
  let connections = 0;
  let unmarked = 0;
  let writes = 0;
  let counts = {
    users: 0,
    shops: 0,
    products: 0,
    orders: false,
    reviews: false,
  };
  for (const Client of new Set([
    pg.Client,
    tsxRequire('pg', import.meta.url).Client,
  ])) {
    t.mock.method(Client.prototype, 'connect', async function () {
      this.number = ++connections;
    });
    t.mock.method(Client.prototype, 'end', async () => {});
    t.mock.method(Client.prototype, 'query', async function (sql, values = []) {
      if (sql.includes('kk_staging_guard.identity')) {
        this.verified = this.number !== unmarked;
        return {
          rows: this.verified
            ? [
                {
                  databaseName: 'preview',
                  roleName: 'fixture',
                  mode: 'staging',
                  purpose: 'synthetic-only-v1',
                  deploymentId,
                },
              ]
            : [],
        };
      }
      if (
        sql.startsWith('BEGIN READ ONLY') ||
        sql.startsWith('SET LOCAL') ||
        sql === 'ROLLBACK'
      )
        return;
      assert.equal(this.verified, true);
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql.startsWith('LOCK TABLE'))
        return;
      if (sql.includes('AS users')) return { rows: [counts] };
      if (sql.startsWith('SELECT password')) return { rows: [tables.User[0]] };
      const table = sql.match(/public\."(\w+)"/)?.[1];
      if (sql.startsWith('INSERT')) {
        writes++;
        assert.ok(!values.includes(password));
        const fields = sql
          .match(/\(([^)]+)\) VALUES/)[1]
          .replaceAll('"', '')
          .split(',');
        tables[table] = [];
        for (let i = 0; i < values.length; i += fields.length) {
          const row = Object.fromEntries(
            fields.map((key, n) => [key, values[i + n]])
          );
          assert.match(row.id, /^kk_sample_/);
          tables[table].push(row);
        }
        return;
      }
      assert.ok(sql.startsWith('SELECT'));
      return {
        rows: tables[table].map(({ createdAt, updatedAt, ...row }) => row),
      };
    });
  }
  for (const change of [
    { KK_DEPLOYMENT_MODE: 'production' },
    { KK_DEPLOYMENT_MODE: 'local' },
    { KK_SAMPLE_OPERATOR_PASSWORD: 'short' },
    { KK_SAMPLE_OPERATOR_EMAIL: '' },
  ]) {
    process.env = { ...env, ...change };
    await assert.rejects(seedSamples());
    assert.equal(connections, 0);
  }
  process.env = { ...env };
  for (const target of [1, 2, 3]) {
    connections = 0;
    unmarked = target;
    await assert.rejects(seedSamples());
    assert.equal(connections, target);
    assert.equal(writes, 0);
  }
  unmarked = 0;
  for (const key of Object.keys(counts)) {
    const original = counts[key];
    counts[key] = 1;
    await assert.rejects(seedSamples());
    assert.equal(writes, 0);
    counts[key] = original;
  }
  await seedSamples();
  assert.equal(writes, 7);
  assert.equal(tables.User.length, 4);
  assert.equal(tables.User[0].role, 'ADMIN');
  assert.ok(await bcrypt.compare(password, tables.User[0].password));
  for (const maker of tables.User.slice(1)) {
    assert.equal(maker.role, 'SELLER');
    assert.equal(maker.password, '!');
  }
  assert.equal(tables.SellerProfile.length, 3);
  assert.equal(tables.Product.length, 8);
  assert.equal(tables.Product.filter(p => !p.stock).length, 1);
  assert.equal(tables.ProductTranslation.length, 8);
  for (const product of tables.Product) {
    assert.ok(
      tables.ProductAttribute.some(row => row.productId === product.id)
    );
    const image = tables.ListingImage.find(row => row.productId === product.id);
    assert.ok(credits[image.url.slice('/samples/'.length)]);
  }
  counts = { ...counts, users: 4, shops: 3, products: 8 };
  await seedSamples();
  tables.Product[0].id = 'kk_sample_foreign';
  await assert.rejects(seedSamples());
  assert.equal(writes, 7);
});

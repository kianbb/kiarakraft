import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { require as tsxRequire } from 'tsx/cjs/api';

const { assertDeploymentPolicy } = tsxRequire(
  '../../lib/deployment-policy.ts',
  import.meta.url
);
const {
  stagingConnectionOptions,
  verifyStagingDatabaseIdentity,
  verifyStagingDatabaseTargets,
} = tsxRequire('../../lib/staging-database.ts', import.meta.url);
const { isValidFormEmail } = tsxRequire(
  '../../lib/valid-email.ts',
  import.meta.url
);
const { products, shops } = tsxRequire('./samples.mts', import.meta.url);

const operatorId = 'kk_sample_operator';
const makerId = handle => 'kk_sample_maker_' + handle;
const shopId = handle => 'kk_sample_shop_' + handle;
const categoryId = slug => 'kk_sample_category_' + slug;
const productId = key => 'kk_sample_product_' + key;

function sampleRows(email, hash) {
  const updatedAt = '2027-01-02 00:00:00';
  return {
    User: [
      { id: operatorId, email, role: 'ADMIN', password: hash, updatedAt },
      ...shops.map(({ handle }) => ({
        id: makerId(handle),
        email: handle + '@example.invalid',
        role: 'SELLER',
        password: '!',
        updatedAt,
      })),
    ],
    SellerProfile: shops.map(shop => ({
      id: shopId(shop.handle),
      userId: makerId(shop.handle),
      ...shop,
      displayName: shop.shopName,
      verified: true,
      updatedAt,
    })),
    Category: [...new Set(products.map(p => p.category))].map(slug => ({
      id: categoryId(slug),
      slug,
      name: slug[0].toUpperCase() + slug.slice(1),
    })),
    Product: products.map((p, index) => ({
      id: productId(p.key),
      sellerId: shopId(p.shop),
      categoryId: categoryId(p.category),
      ...p.fa,
      slug: 'sample-' + p.key,
      stock: p.stock,
      priceToman: p.priceToman,
      active: true,
      isTest: false,
      eligibilityStatus: 'APPROVED',
      createdAt: `2027-01-02 00:00:${String(index).padStart(2, '0')}`,
      updatedAt,
    })),
    ProductTranslation: products.map(p => ({
      id: 'kk_sample_en_' + p.key,
      productId: productId(p.key),
      locale: 'en',
      ...p.en,
      updatedAt,
    })),
    ListingImage: products.map(p => ({
      id: 'kk_sample_photo_' + p.key,
      productId: productId(p.key),
      url: `/samples/${p.key}.webp`,
    })),
    ProductAttribute: products.flatMap(p =>
      Object.entries(p.facts).map(([key, value]) => ({
        id: `kk_sample_fact_${p.key}_${key}`,
        productId: productId(p.key),
        key,
        value,
      }))
    ),
  };
}

// A rerun is read-only. Require the complete original set, including ownership,
// rather than treating an arbitrary kk_sample_ prefix as authority to overwrite.
async function alreadySeeded(client, email, password) {
  const {
    rows: [counts],
  } = await client.query(`SELECT
    (SELECT count(*)::int FROM public."User") AS users,
    (SELECT count(*)::int FROM public."SellerProfile") AS shops,
    (SELECT count(*)::int FROM public."Product") AS products,
    EXISTS (SELECT FROM public."Order") AS orders,
    EXISTS (SELECT FROM public."Review") AS reviews`);
  if (counts.orders || counts.reviews) throw new Error();
  if (!counts.users && !counts.shops && !counts.products) return false;
  if (
    counts.users !== shops.length + 1 ||
    counts.shops !== shops.length ||
    counts.products !== products.length
  )
    throw new Error();

  const {
    rows: [operator],
  } = await client.query(
    'SELECT password FROM public."User" WHERE id = $1 AND email = $2 AND role = $3',
    [operatorId, email, 'ADMIN']
  );
  if (!operator || !(await bcrypt.compare(password, operator.password)))
    throw new Error();

  for (const [table, expected] of Object.entries(
    sampleRows(email, operator.password)
  )) {
    const fields = Object.keys(expected[0]).filter(
      key => key !== 'createdAt' && key !== 'updatedAt'
    );
    const { rows } = await client.query(
      `SELECT ${fields.map(pg.escapeIdentifier).join(',')} FROM public.${pg.escapeIdentifier(table)}` +
        (table === 'Category' ? ' WHERE id = ANY($1::text[])' : ''),
      table === 'Category' ? [expected.map(row => row.id)] : []
    );
    if (
      rows.length !== expected.length ||
      !expected.every(({ createdAt, updatedAt, ...row }) =>
        rows.some(actual => isDeepStrictEqual(actual, row))
      )
    )
      throw new Error();
  }
  return true;
}

async function insertRows(client, table, rows) {
  const fields = Object.keys(rows[0]);
  const values = [];
  const tuples = rows.map(
    row =>
      '(' + fields.map(field => '$' + values.push(row[field])).join(',') + ')'
  );
  await client.query(
    `INSERT INTO public.${pg.escapeIdentifier(table)} (${fields.map(pg.escapeIdentifier).join(',')}) VALUES ${tuples.join(',')}`,
    values
  );
}

export async function seedSamples() {
  if (process.env.KK_DEPLOYMENT_MODE !== 'staging') throw new Error();
  const policy = assertDeploymentPolicy();
  if (policy.mode !== 'staging') throw new Error();
  const email = process.env.KK_SAMPLE_OPERATOR_EMAIL?.trim().toLowerCase();
  const password = process.env.KK_SAMPLE_OPERATOR_PASSWORD;
  if (
    !isValidFormEmail(email) ||
    !password ||
    Array.from(password.trim()).length < 16 ||
    bcrypt.truncates(password)
  )
    throw new Error();

  await verifyStagingDatabaseTargets();
  const client = new pg.Client(
    stagingConnectionOptions(policy.directUrl, policy)
  );
  try {
    await client.connect();
    await verifyStagingDatabaseIdentity(client, policy, policy.directUrl);
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query(
      'LOCK TABLE public."User", public."SellerProfile", public."Product", public."Order", public."Review" IN SHARE ROW EXCLUSIVE MODE'
    );
    if (!(await alreadySeeded(client, email, password))) {
      const data = sampleRows(email, await bcrypt.hash(password, 12));
      for (const [table, rows] of Object.entries(data))
        await insertRows(client, table, rows);
    }
    await client.query('COMMIT');
  } catch {
    await client.query('ROLLBACK').catch(() => {});
    throw new Error();
  } finally {
    await client.end().catch(() => {});
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  seedSamples().catch(() => {
    console.error(
      'Sample setup refused. Check staging identity, operator settings and existing content.'
    );
    process.exitCode = 1;
  });
}

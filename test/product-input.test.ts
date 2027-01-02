import { productPhotoOwnerPrefix } from '../lib/product-image-id';
import * as events from '../lib/events';
import assert from 'node:assert/strict';
import {
  isStagingDeployment,
  type DeploymentEnvironment,
} from '../lib/deployment-policy';
import * as moderation from '../lib/product-moderation';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsx } from 'react/jsx-runtime';
import * as intl from 'next-intl';
import * as photos from '../app/[locale]/seller/products/product-photos';
import { parseProductNumber, parseTags } from '../lib/product-fields';
import { photoDimensions } from '../lib/product-photo';
import en from '../locales/en.json';
import fa from '../locales/fa.json';
import crypto from 'node:crypto';
import * as productInput from '../lib/product-input';
import * as listingDraft from '../lib/listing-draft';
import { loadRoute } from './helpers/load-route';

const {
  createProductSchema,
  updateProductSchema,
  readProductInput,
  ProductInputError,
  PRODUCT_INPUT_LIMITS,
} = productInput;
const createBody = {
  name: 'Handmade bowl',
  description: 'A handmade ceramic bowl.',
  price: 120000,
  stock: 3,
  category: 'ceramics',
  tags: 'ceramic, handmade',
  images: [
    {
      url:
        'https://res.cloudinary.com/synthetic/image/upload/' +
        productPhotoOwnerPrefix('synthetic-user') +
        'bowl.jpg',
      alt: 'Bowl',
      sortOrder: 0,
    },
  ],
  useAI: false,
};
const updateBody = {
  title: createBody.name,
  description: createBody.description,
  priceToman: createBody.price,
  stock: createBody.stock,
  category: 'ceramics',
  imageUrl: createBody.images[0].url,
  tags: ['ceramic', 'handmade'],
  useAI: false,
};

type ResponseValue = { status: number; data: Record<string, unknown> };
type Handler = (
  request: Request,
  context?: { params: Promise<{ id: string }> }
) => Promise<ResponseValue>;

function harness(mode: 'create' | 'update', env: DeploymentEnvironment = {}) {
  const state = {
    writes: [] as Array<Record<string, unknown>>,
    imageWrites: [] as unknown[],
    productReads: 0,
    categoryReads: 0,
    jobs: 0,
    scheduled: 0,
    committed: false,
    providers: 0,
    operations: [] as string[],
    refreshed: [] as string[],
    invalidations: 0,
    needsTranslation: undefined as boolean | undefined,
    wakes: 0,
  };
  const product = {
    id: 'synthetic-product',
    slug: 'synthetic-bowl',
    eligibilityStatus: 'APPROVED',
    eligibilityReasons: null,
    title: 'Handmade bowl',
    description: 'A handmade ceramic bowl.',
    priceToman: 120000,
    stock: 3,
    images: [],
    attributes: [{ key: 'MATERIAL', value: 'Clay' }],
  };
  const prisma = {
    async $transaction(operation: (tx: unknown) => Promise<unknown>) {
      const result = await operation(this);
      state.committed = true;
      return result;
    },
    async $queryRaw(sql: TemplateStringsArray, ...values: string[]) {
      assert.match(
        sql.join('?'),
        /FROM "Product"\s+WHERE "id" = \? AND "sellerId" = \? FOR UPDATE/
      );
      assert.deepEqual(values, [product.id, 'synthetic-seller']);
      state.operations.push('lock');
      return [product];
    },
    event: { create: async () => ({}) },
    cartItem: { deleteMany: async () => state.operations.push('cart') },
    wishlistItem: { deleteMany: async () => state.operations.push('wishlist') },
    review: { deleteMany: async () => state.operations.push('reviews') },
    productEnhancementSuggestion: { deleteMany: async () => ({ count: 0 }) },
    productAttribute: {
      findMany: async () => {
        state.operations.push('facts');
        return product.attributes;
      },
      upsert: async () => state.operations.push('upsert'),
      delete: async () => state.operations.push('remove'),
    },
    productTranslation: {
      findUnique: async () => ({ id: 'existing-english-copy' }),
      deleteMany: async ({ where }: { where: { locale?: string } }) => {
        state.operations.push('translations');
        if (!where.locale) return { count: 1 };
        state.invalidations++;
        assert.deepEqual(JSON.parse(JSON.stringify(where)), {
          productId: product.id,
          locale: 'en',
          sourceHash: { not: null, notIn: ['synthetic'] },
        });
        return { count: 0 };
      },
    },
    user: {
      findUnique: async () => ({
        id: 'synthetic-user',
        sellerProfile: { id: 'synthetic-seller', verified: true },
      }),
    },
    category: {
      findUnique: async () => {
        state.categoryReads++;
        return { id: 'synthetic-category' };
      },
    },
    product: {
      delete: async () => {
        state.operations.push('delete');
        return { slug: product.slug };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push(data);
        return { ...product, ...data };
      },
      findUniqueOrThrow: async () => {
        state.productReads++;
        return product;
      },
      findFirst: async () => {
        state.productReads++;
        return product;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.writes.push(data);
        return {
          ...product,
          ...Object.fromEntries(
            Object.entries(data).filter(([, value]) => value !== undefined)
          ),
        };
      },
    },
    listingImage: {
      deleteMany: async () => state.operations.push('images'),
      createMany: async ({ data }: { data: unknown }) => {
        state.imageWrites.push(data);
      },
    },
  };
  const provider = () => {
    state.providers++;
    assert.fail('No provider calls are allowed in input tests');
  };
  const passthrough = (handler: Handler) => handler;
  const dependencies = {
    '@/lib/product-moderation': moderation,
    '@/lib/deployment-policy': {
      isStagingDeployment: () => isStagingDeployment(env),
    },
    'next/server': {
      NextResponse: {
        json: (
          data: Record<string, unknown>,
          options?: { status: number }
        ) => ({ status: options?.status ?? 200, data }),
      },
    },
    '@/lib/auth': {
      auth: async () => ({
        user: {
          id: 'synthetic-user',
          email: 'synthetic@example.test',
          role: 'SELLER',
        },
      }),
    },
    '@/lib/events': events,
    '@/lib/prisma': { prisma },
    '@/lib/product-input': productInput,
    '@/lib/listing-draft': listingDraft,
    '@/lib/translator': { translateProductFields: provider },
    '@/lib/moderation-ai': { assessProductWithAI: provider },
    '@/lib/product-enhancement-openai': {
      enhanceProductBeforeApproval: provider,
    },
    '@/lib/cloudinary': { uploadImageToCloudinary: provider },
    '@/lib/rateLimit': {
      sellerProductRateLimit: {},
      withRateLimit: (_config: unknown, handler: Handler) => handler,
    },
    '@/lib/cache': {
      revalidateProductPublication: async ({ slug }: { slug: string }) => {
        assert.ok(state.committed);
        state.refreshed.push(slug);
      },
    },
    '@sentry/nextjs': {
      captureException: () => {},
      addBreadcrumb: () => {},
      setUser: () => {},
    },
    crypto,
    '@/lib/csrf': { withCSRF: passthrough },
    '@/lib/jobs/schedule': {
      scheduleDueJobs() {
        state.wakes++;
      },
      scheduleJobs() {
        assert.ok(state.committed);
        state.scheduled++;
      },
    },
    '@/lib/jobs/product-enqueue': {
      productSourceHash: () => 'synthetic',
      enqueueProductJobs: async (
        tx: unknown,
        _product: unknown,
        _useAI: boolean,
        needsTranslation: boolean
      ) => {
        state.needsTranslation = needsTranslation;
        assert.equal(tx, prisma);
        state.jobs++;
      },
    },
  };
  const route = loadRoute<{ POST: Handler; PUT: Handler; DELETE: Handler }>(
    mode === 'create'
      ? 'app/api/seller/products/route.ts'
      : 'app/api/seller/products/[id]/route.ts',
    dependencies,
    { env: { NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: 'synthetic' } }
  );
  return {
    state,
    remove: () =>
      route.DELETE(new Request('http://localhost', { method: 'DELETE' }), {
        params: Promise.resolve({ id: product.id }),
      }),
    async invoke(
      body: unknown,
      options: {
        raw?: boolean;
        headers?: Record<string, string>;
        stream?: ReadableStream<Uint8Array<ArrayBuffer>>;
      } = {}
    ) {
      const request = new Request(
        'http://localhost/api/seller/products/synthetic-product',
        {
          method: mode === 'create' ? 'POST' : 'PUT',
          headers: { 'content-type': 'application/json', ...options.headers },
          body:
            options.stream ??
            (options.raw ? String(body) : JSON.stringify(body)),
          ...(options.stream ? { duplex: 'half' } : {}),
        } as RequestInit
      );
      return mode === 'create'
        ? route.POST(request)
        : route.PUT(request, {
            params: Promise.resolve({ id: 'synthetic-product' }),
          });
    },
  };
}

async function rejected(
  mode: 'create' | 'update',
  body: unknown,
  status = 400,
  options: Parameters<ReturnType<typeof harness>['invoke']>[1] = {}
) {
  const test = harness(mode);
  const response = await test.invoke(body, options);
  assert.equal(
    response.status,
    status,
    `${mode} invalid input must return ${status}`
  );
  assert.equal(
    test.state.writes.length,
    0,
    'invalid input must not write products'
  );
  assert.equal(
    test.state.imageWrites.length,
    0,
    'invalid input must not write images'
  );
  assert.equal(
    test.state.productReads,
    0,
    'invalid input must be rejected before product lookup'
  );
  assert.equal(
    test.state.categoryReads,
    0,
    'invalid input must be rejected before category lookup'
  );
  assert.equal(test.state.scheduled, 0);
  assert.equal(test.state.jobs, 0, 'invalid input must not schedule AI work');
  assert.equal(test.state.providers, 0);
}

async function checkSellerForms() {
  const { ProductForm } = loadRoute<
    typeof import('../app/[locale]/seller/products/product-form')
  >('app/[locale]/seller/products/product-form.tsx', {
    react: await import('react'),
    'react/jsx-runtime': await import('react/jsx-runtime'),
    'next/navigation': { useRouter: () => ({}) },
    'next-intl': intl,
    '@/components/useUnsavedChanges':
      await import('../components/useUnsavedChanges'),
    '@/components/checkout/PurchasePage':
      await import('../components/checkout/PurchasePage'),
    '@/components/ui/button': await import('../components/ui/button'),
    '@/components/ui/input': await import('../components/ui/input'),
    '@/lib/use-hydrated': await import('../lib/use-hydrated'),
    '@/lib/product-fields': await import('../lib/product-fields'),
    '@/lib/utils': await import('../lib/utils'),
    './product-photos': photos,
    './listing-draft':
      await import('../app/[locale]/seller/products/listing-draft'),
  });
  assert.equal(parseProductNumber('۱٬۲۰۰٬۰۰۰'), 1200000);
  assert.equal(parseProductNumber('1,200،000'), 1200000);
  assert.equal(parseProductNumber(' ١ ۲۰۰ '), 1200);
  assert.equal(parseProductNumber('۰'), 0);
  for (const input of [
    '',
    '   ',
    ',',
    '-1',
    '1.2',
    '۳٫۵',
    '4e3',
    '1,20',
    '۲۱۴۷۴۸۳۶۴۸',
  ])
    assert.equal(parseProductNumber(input), null);
  assert.deepEqual(parseTags(' سفال ، , handmade, blue، '), [
    'سفال',
    'handmade',
    'blue',
  ]);
  assert.deepEqual(parseTags('، ,'), []);
  const stored = ['clay, red', 'کاسه، لعاب', 'old'];
  assert.equal(productInput.changedTags(stored, 'fa'), undefined);
  assert.deepEqual(
    productInput.changedTags(stored, 'fa', ['new'], stored.slice(0, 2)),
    [...stored.slice(0, 2), 'new']
  );
  assert.throws(
    () => productInput.changedTags(stored, 'fa', [], ['forged, tag']),
    ProductInputError
  );
  const bilingual = { fa: ['سفال'], en: ['pottery'] };
  assert.deepEqual(productInput.listingTags(bilingual, 'en'), ['pottery']);
  assert.equal(productInput.changedTags(bilingual, 'fa', ['سفال']), undefined);
  assert.deepEqual(productInput.changedTags(bilingual, 'en', []), {
    fa: ['سفال'],
    en: [],
  });
  assert.deepEqual(productInput.changedTags(null, 'fa', ['سفال']), ['سفال']);
  assert.deepEqual(photoDimensions(4032, 3024), { width: 2000, height: 1500 });
  assert.deepEqual(photoDimensions(3000, 4000), { width: 1500, height: 2000 });
  assert.deepEqual(photoDimensions(400, 300), { width: 400, height: 300 });
  assert.deepEqual(photoDimensions(1, 9000), { width: 1, height: 2000 });

  for (const [locale, messages] of Object.entries({ en, fa })) {
    for (const [id, label] of [
      [undefined, messages.seller.createProduct],
      ['listing', messages.seller.updateProduct],
    ] as const) {
      const html = renderToStaticMarkup(
        jsx(intl.NextIntlClientProvider, {
          locale,
          messages,
          timeZone: 'Asia/Tehran',
          children: jsx(ProductForm, {
            id,
            userId: 'seller',
            commaTags: id ? ['clay, red'] : [],
            approved: !!id,
            categories: [
              { slug: 'ceramics', label: messages.categories.ceramics },
            ],
            images: [],
            initial: {
              title: 'Bowl',
              description: 'A handmade bowl',
              material: id ? 'گل رس' : undefined,
              category: 'ceramics',
              price: '۱٬۲۰۰٬۰۰۰',
              stock: '۳',
              tags: '',
            },
          }),
        })
      );
      assert.ok(
        html.includes(locale === 'fa' ? '۱٬۲۰۰٬۰۰۰ تومان' : '1,200,000 TMN')
      );
      assert.equal(html.includes(messages.seller.approvedChanges), !!id);
      assert.ok(html.includes(messages.productFacts.heading));
      assert.ok(html.includes(messages.seller.factsOptional));
      assert.ok(html.includes(messages.seller.factExamples.dimensions));
      assert.match(html, /<textarea[^>]*id="care"/);
      assert.equal(html.includes('value="گل رس"'), !!id);
      assert.doesNotMatch(html, /type="number"/);
      assert.match(html, /<form[^>]*method="post"/i);
      assert.doesNotMatch(
        html,
        /name="(?:title|description|tags|stock|price)"/
      );
      assert.match(
        html,
        /<button(?=[^>]*type="submit")(?=[^>]*disabled)[^>]*>/
      );
      if (id) assert.match(html, /clay, red/);
      const actions = [
        ...html.matchAll(/<button[^>]*type="submit"[^>]*>([^<]*)<\/button>/g),
      ];
      assert.deepEqual(
        actions.map(match => match[1]),
        [label]
      );
      assert.doesNotMatch(html, /with(?:out)? AI|هوش مصنوعی/);
    }
  }
}

async function run() {
  await checkSellerForms();
  for (const facts of [
    { origin: 'unknown' },
    { material: 'a'.repeat(161) },
    { care: 'a'.repeat(401) },
    { dimensions: 'https://example.invalid' },
    { technique: '<script>bad()</script>' },
    { dimensions: '20\n30 cm' },
    { region: 1 },
    null,
  ]) {
    await rejected('create', { ...createBody, facts });
    await rejected('update', { facts });
  }
  const facts = {
    material: 'a'.repeat(160),
    care: 'ب'.repeat(200) + '\n' + 'ب'.repeat(199),
  };
  assert.deepEqual(
    createProductSchema.parse({ ...createBody, facts }).facts,
    facts
  );
  assert.deepEqual(updateProductSchema.parse({ facts }).facts, facts);
  const unchanged = harness('update');
  assert.equal(
    (await unchanged.invoke({ facts: { material: ' Clay ', care: ' ' } }))
      .status,
    200
  );
  assert.deepEqual(unchanged.state.operations, ['lock', 'facts']);
  assert.equal(unchanged.state.jobs, 0);
  assert.equal(unchanged.state.writes[0].revision, undefined);
  const changed = harness('update');
  assert.equal(
    (await changed.invoke({ facts: { material: '', care: 'Wash by hand' } }))
      .status,
    200
  );
  assert.deepEqual(changed.state.operations, [
    'lock',
    'facts',
    'remove',
    'upsert',
  ]);
  assert.equal(changed.state.writes[0].eligibilityStatus, 'PENDING');
  assert.equal(changed.state.jobs, 1);
  assert.equal(changed.state.invalidations, 0);
  await rejected(
    'create',
    { ...createBody, expectedUserId: 'another-user' },
    403
  );
  await rejected(
    'create',
    {
      ...createBody,
      images: [
        {
          url: createBody.images[0].url.replace(
            productPhotoOwnerPrefix('synthetic-user'),
            productPhotoOwnerPrefix('other')
          ),
        },
      ],
    },
    403
  );
  const sameUser = harness('create');
  assert.equal(
    (await sameUser.invoke({ ...createBody, expectedUserId: 'synthetic-user' }))
      .status,
    200
  );
  assert.equal('expectedUserId' in sameUser.state.writes[0], false);
  for (const env of [
    { KK_DEPLOYMENT_MODE: 'staging', VERCEL_ENV: 'production' },
    { VERCEL_ENV: 'preview' },
  ]) {
    for (const mode of ['create', 'update'] as const) {
      const staged = harness(mode, env);
      const response = await staged.invoke(
        mode === 'create' ? createBody : updateBody
      );
      assert.equal(response.status, 200);
      assert.equal(staged.state.writes[0].eligibilityStatus, 'REVIEW');
      assert.equal(
        staged.state.writes[0].eligibilityReasons,
        moderation.MANUAL_REVIEW
      );
      assert.equal(staged.state.jobs, 0);
      assert.equal(staged.state.scheduled, 0);
    }
  }
  for (const mode of ['create', 'update'] as const) {
    const base = mode === 'create' ? createBody : updateBody;
    const priceKey = mode === 'create' ? 'price' : 'priceToman';
    for (const field of [priceKey, 'stock']) {
      for (const value of [
        -1,
        1.25,
        '100',
        null,
        true,
        {},
        [],
        2_147_483_648,
        Number.MAX_SAFE_INTEGER,
        1e100,
      ]) {
        await rejected(mode, { ...base, [field]: value });
      }
    }
    const titleKey = mode === 'create' ? 'name' : 'title';
    for (const change of [
      { [titleKey]: 42 },
      { [titleKey]: '  ' },
      { [titleKey]: 'x'.repeat(201) },
      { [titleKey]: ' '.repeat(201) + 'Bowl' },
      { description: {} },
      { description: 'short' },
      { description: 'A <script>alert(1)</script> bowl' },
      { [titleKey]: 'https://example.invalid' },
      { tags: ['www.example.invalid'] },
      { tags: ['one,two'] },
      { tags: ['یک،دو'] },
      { description: 'x'.repeat(5001) },
      { description: ' '.repeat(5001) + 'Handmade ceramic bowl' },
      { category: 'x'.repeat(81) },
      { category: {} },
      { tags: Array(21).fill('tag') },
      { tags: ['x'.repeat(81)] },
      { tags: [1] },
      { tags: 'x'.repeat(2001) },
      { useAI: 'false' },
      { useAI: null },
      { arbitrary: 'unrecognized-field' },
    ])
      await rejected(mode, { ...base, ...change });
    for (const malformed of [null, [], 'string'])
      await rejected(mode, malformed);
    await rejected(mode, '{"stock":', 400, { raw: true });
    await rejected(mode, base, 415, {
      headers: { 'content-type': 'text/plain' },
    });
    await rejected(mode, base, 413, {
      headers: { 'content-length': String(PRODUCT_INPUT_LIMITS.bodyBytes + 1) },
    });
    await rejected(mode, base, 400, { headers: { 'content-length': '-1' } });
    await rejected(mode, ' '.repeat(PRODUCT_INPUT_LIMITS.bodyBytes + 1), 413, {
      raw: true,
    });
    // A small declared length cannot bypass the actual streamed byte cap.
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        controller.enqueue(new Uint8Array(32769).fill(32));
      },
      cancel() {
        cancelled = true;
      },
    });
    await rejected(mode, '', 413, {
      stream,
      headers: { 'content-length': '1' },
    });
    assert.equal(cancelled, true);
    await rejected(mode, { ...base, [priceKey]: 0 });
    for (const value of [0, PRODUCT_INPUT_LIMITS.postgresIntMax]) {
      const price = value || 1;
      const test = harness(mode);
      const response = await test.invoke({
        ...base,
        [priceKey]: price,
        stock: value,
      });
      assert.equal(response.status, 200);
      assert.equal(test.state.writes[0].priceToman, price);
      assert.equal(test.state.writes[0].stock, value);
      assert.equal(test.state.scheduled, 1);
      assert.equal(
        test.state.jobs,
        1,
        'existing background scheduling is preserved'
      );
      assert.equal(test.state.providers, 0);
    }
  }
  for (const mode of ['create', 'update'] as const) {
    const test = harness(mode);
    const key = mode === 'create' ? 'name' : 'title';
    const body = mode === 'create' ? createBody : updateBody;
    assert.equal(
      (await test.invoke({ ...body, [key]: 'A' })).status,
      200,
      'one-character craft names remain compatible with the existing form'
    );
  }
  for (const patch of [{ stock: 4 }, { ...updateBody, priceToman: 1 }]) {
    const edit = harness('update');
    assert.equal((await edit.invoke(patch)).status, 200);
    assert.deepEqual(edit.state.refreshed, ['synthetic-bowl']);
    assert.equal(edit.state.invalidations, 0);
    if ('category' in patch) {
      assert.equal(edit.state.needsTranslation, false);
      assert.equal(edit.state.jobs, 1);
    } else {
      assert.equal(edit.state.jobs, 0);
      assert.equal(edit.state.scheduled, 0);
      assert.equal(edit.state.writes[0].revision, undefined);
    }
    assert.equal(edit.state.wakes, 1);
  }
  for (const patch of [
    { title: 'New title' },
    { description: 'Changed description' },
  ]) {
    const edit = harness('update');
    assert.equal((await edit.invoke(patch)).status, 200);
    assert.deepEqual(edit.state.refreshed, ['synthetic-bowl']);
    assert.equal(edit.state.invalidations, 1);
    assert.equal(edit.state.needsTranslation, false);
  }
  const deletion = harness('update');
  assert.equal((await deletion.remove()).status, 200);
  assert.deepEqual(deletion.state.refreshed, ['synthetic-bowl']);
  assert.deepEqual(deletion.state.operations, [
    'lock',
    'cart',
    'wishlist',
    'reviews',
    'translations',
    'images',
    'delete',
  ]);
  for (const images of [
    Array(9).fill(createBody.images[0]),
    Array(11).fill(createBody.images[0]),
    [{ ...createBody.images[0], alt: 'https://example.invalid' }],
    [{ ...createBody.images[0], alt: '<script>bad()</script>' }],
    [{ url: 'javascript:alert(1)' }],
    [{ url: 'http://example.test/image.jpg' }],
    [{ url: 'https://user:pass@example.test/image.jpg' }],
    [{ url: 'https://example.test/image.jpg#fragment' }],
    [{ url: 123 }],
    [{ url: 'https://example.test/' + 'x'.repeat(2048) }],
    [{ ...createBody.images[0], sortOrder: -1 }],
    [{ ...createBody.images[0], sortOrder: 0.5 }],
    [{ ...createBody.images[0], alt: 'x'.repeat(201) }],
  ])
    await rejected('create', { ...createBody, images });
  await rejected('create', { ...createBody, slug: '../invalid' });
  await rejected('update', { ...updateBody, active: 'true' });
  await rejected('update', { ...updateBody, imageUrl: 'file:///image.jpg' });
  await rejected('update', { useAI: false });
  for (const field of ['name', 'description', 'price']) {
    const missing = { ...createBody } as Record<string, unknown>;
    delete missing[field];
    await rejected('create', missing);
  }
  const defaults = harness('create');
  assert.equal(
    (
      await defaults.invoke({
        name: createBody.name,
        description: createBody.description,
        price: 1,
      })
    ).status,
    200
  );
  assert.equal(defaults.state.writes[0].stock, 0);
  assert.equal(defaults.state.imageWrites.length, 0);
  const partial = harness('update');
  assert.equal((await partial.invoke({ stock: 0, active: false })).status, 200);
  assert.equal(partial.state.writes[0].active, false);
  assert.equal(partial.state.writes[0].title, undefined);
  // Cancellation cleanup cannot delay the error response indefinitely.
  const stalledCancellation = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(new Uint8Array(PRODUCT_INPUT_LIMITS.bodyBytes + 1));
    },
    cancel() {
      return new Promise(() => {});
    },
  });
  let cancelTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    await assert.rejects(
      Promise.race([
        readProductInput(
          { headers: new Headers(), body: stalledCancellation },
          createProductSchema
        ),
        new Promise((_, reject) => {
          cancelTimer = setTimeout(
            () => reject(new Error('Cancellation stalled input rejection')),
            500
          );
        }),
      ]),
      (error: unknown) =>
        error instanceof ProductInputError && error.status === 413
    );
  } finally {
    clearTimeout(cancelTimer);
  }
  // Schema-level non-JSON numeric values must fail too, without coercion.
  for (const value of [NaN, Infinity, -Infinity]) {
    assert.equal(
      createProductSchema.safeParse({ ...createBody, price: value }).success,
      false
    );
    assert.equal(
      updateProductSchema.safeParse({ stock: value }).success,
      false
    );
  }
  assert.equal(
    createProductSchema.parse({ ...createBody, useAI: undefined }).useAI,
    true
  );
  assert.equal(updateProductSchema.parse({ stock: 0 }).useAI, true);
  // Persian byte counts and split UTF-8 chunks are decoded correctly.
  const persian = {
    ...createBody,
    name: 'سفال دست‌ساز',
    description: 'یک ظرف سفالی دست‌ساز زیبا',
  };
  const bytes = new TextEncoder().encode(JSON.stringify(persian));
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (let index = 0; index < bytes.length; index++)
        controller.enqueue(bytes.slice(index, index + 1));
      controller.close();
    },
  });
  const decoded = await readProductInput(
    { headers: new Headers(), body: stream },
    createProductSchema
  );
  assert.equal(decoded.name, persian.name);
  await assert.rejects(
    readProductInput(
      { headers: new Headers(), body: null },
      createProductSchema
    ),
    (error: unknown) =>
      error instanceof ProductInputError && error.status === 400
  );
  console.log(
    '✓ Seller create/edit input boundaries pass actual-route adversarial, range, size and compatibility regressions'
  );
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

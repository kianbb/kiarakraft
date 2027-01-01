import assert from 'node:assert/strict';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import {
  AIBudgetError,
  type AIReservation,
  type AISettlement,
} from '../lib/ai-budget';
import {
  createGateway,
  listingDraftConfig,
  requireAIResult,
} from '../lib/ai/gateway';
import { draftPhotos } from '../lib/listing-draft-photos';
import { productPhotoOwnerPrefix } from '../lib/product-image-id';
import { draftSuggestions, listingDraftInput } from '../lib/listing-draft';
import { hasDraftContact } from '../lib/product-fields';
import { openAIModel } from '../lib/ai/openai';
import { enhanceProductBeforeApproval } from '../lib/product-enhancement-openai';
import { env, response } from './helpers/ai-model';
import { loadRoute } from './helpers/load-route';

const translation = { from: 'fa' as const, to: 'en' as const, texts: ['سفال'] };
const output = { translations: ['pottery'] };
const listing = {
  userId: 'synthetic-actor',
  title: 'کاسه',
  description: 'کاسه سفالی',
};
const draft = { userId: listing.userId, sellerText: listing.description };
const transient = () =>
  new APICallError({
    url: 'https://example.invalid',
    requestBodyValues: {},
    statusCode: 503,
    message: 'private provider error',
  });

function fixture(
  doGenerate: MockLanguageModelV4['doGenerate'] = async () => response(output),
  overrides: Partial<Parameters<typeof createGateway>[0]> = {}
) {
  const model = new MockLanguageModelV4({ doGenerate });
  const reservations: AIReservation[] = [];
  const records: (AISettlement & { id: string })[] = [];
  const gateway = createGateway({
    env,
    model: () => ({ model, dispatched: true }),
    timeoutMs: 1000,
    reserve: async ({ userId, purpose, kind }) => {
      assert.ok(userId);
      const reservation = {
        id: String(reservations.length + 1),
        actorId: userId,
        userId: userId.startsWith('service:') ? null : userId,
        purpose,
        kind,
        reservedUsd: 0.05,
        userLimitUsd: 1,
        userMonthlyReservedUsd: 0.05,
        globalMonthlyReservedUsd: 0.05,
      };
      reservations.push(reservation);
      return reservation;
    },
    settle: async ({ id }, usage) => {
      records.push({ id, ...usage });
    },
    ...overrides,
  });
  return { gateway, model, reservations, records };
}

async function checkDraftPhotos() {
  const cloud = 'test-cloud';
  const root = 'https://res.cloudinary.com/test-cloud/image/upload/';
  const folder = productPhotoOwnerPrefix(draft.userId);
  const url = root + 'v42/' + folder + 'photo.png';
  const signal = new AbortController().signal;
  let calls = 0;
  const image = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls++;
    assert.equal(
      input,
      root + 'c_limit,h_1024,w_1024/v42/' + folder + 'photo.png'
    );
    assert.equal(init?.redirect, 'error');
    assert.ok(init?.signal);
    return new Response(new Uint8Array([1, 2]), {
      headers: { 'Content-Type': 'image/png' },
    });
  };
  for (const invalid of [
    url.replace('res.cloudinary.com', 'other.invalid'),
    url.replace(cloud, 'other-cloud'),
    url.replace('https://', 'https://user@'),
    url.replace('https://', 'http://'),
    url.replace(folder, productPhotoOwnerPrefix('other-maker')),
    url.replace('v42/', 'c_fill/v42/'),
    url.replace(folder, 'elsewhere/%2e%2e/' + folder),
    url + '?redirect=1',
    url + '#fragment',
  ]) {
    assert.equal(
      await draftPhotos([url, invalid], draft.userId, cloud, signal, image),
      null
    );
  }
  assert.equal(calls, 0);
  const result = await draftPhotos([url], draft.userId, cloud, signal, image);
  assert.deepEqual(result, [
    { mediaType: 'image/png', data: Buffer.from([1, 2]) },
  ]);
  assert.equal(calls, 1);
  const headers = { 'Content-Type': 'image/png' };
  for (const fixture of [
    Response.redirect('https://other.invalid'),
    new Response('short', {
      headers: { ...headers, 'Content-Length': '99999999' },
    }),
    new Response(new Uint8Array(4 * 1024 * 1024), { headers }),
    new Response('html'),
  ]) {
    assert.equal(
      await draftPhotos(
        [url],
        draft.userId,
        cloud,
        signal,
        async () => fixture
      ),
      null
    );
  }
  let timedOut = false;
  const slow: typeof fetch = async (_, init) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => resolve(new Response('late', { headers })),
        500
      );
      init!.signal!.addEventListener('abort', () => {
        clearTimeout(timer);
        timedOut = true;
        reject(new Error('Timed out'));
      });
    });
  assert.equal(
    await draftPhotos([url], draft.userId, cloud, signal, slow, 10),
    null
  );
  assert.equal(timedOut, true);
}

async function run() {
  await checkDraftPhotos();
  const enabled = {
    ...env,
    AI_MONTHLY_USER_BUDGET_USD: '1',
    AI_MONTHLY_GLOBAL_BUDGET_USD: '2',
    AI_TEXT_REQUEST_RESERVATION_USD: '0.05',
  };
  assert.ok(listingDraftConfig(draft.userId, enabled));
  for (const disabled of [
    env,
    { ...enabled, OPENAI_API_KEY: '' },
    { ...enabled, AI_TEXT_REQUEST_RESERVATION_USD: '0' },
    { ...enabled, VERCEL_ENV: 'preview' },
  ])
    assert.equal(listingDraftConfig(draft.userId, disabled), null);
  const words = {
    expectedUserId: 'actor',
    name: '12345',
    description: '67890',
  };
  assert.ok(listingDraftInput.safeParse(words).success);
  for (const text of [
    'تماس ۰۹۱۲ ۳۴۵ ۶۷۸۹',
    '0912-345-6789',
    'تلفن (٠٢١) ٢٣٤٥ ٦٧٨٩',
    '۰۳۱–۱۲۳۴–۵۶۷۸',
    '+۹۸ (۹۱۲) ۳۴۵-۶۷۸۹',
    '٠٠٩٨ ٢١ ١٢٣٤ ٥٦٧٨',
    '+1 [202] 555-0123',
    'email maker+blue@example.invalid',
    'نشانی سازنده@نمونه.ایران',
    '۰۹۱۲.۱۲۳.۴۵۶۷',
    '021/1234/5678',
  ]) {
    assert.ok(hasDraftContact(text, ''), text);
    assert.ok(hasDraftContact('', text), text);
    assert.equal(
      listingDraftInput.safeParse({ ...words, description: text }).success,
      false
    );
  }
  assert.ok(hasDraftContact('۰۹۱۲', '۳۴۵ ۶۷۸۹'));
  for (const text of [
    '۱٬۲۰۰٬۰۰۰ تومان',
    '20 x 30 cm',
    '۱۴۰۵',
    '0.5',
    '٢٤ عدد',
    '1200000',
    '۱۴۰۵/۱۰/۱۲',
    '05/10/1405',
    'ضخامت 0.25 تا 0.50 سانتی‌متر',
  ]) {
    assert.equal(hasDraftContact('کاسه سفالی', text), false, text);
    assert.ok(
      listingDraftInput.safeParse({
        ...words,
        name: 'کاسه سفالی',
        description: text,
      }).success
    );
  }
  for (const extra of [
    { name: '1234 ' },
    { photos: ['a', 'b', 'c'] },
    { email: 'private' },
    { expectedUserId: undefined },
  ])
    assert.equal(
      listingDraftInput.safeParse({ ...words, ...extra }).success,
      false
    );
  const unavailable = fixture(undefined, {
    env: { OPENAI_API_KEY: env.OPENAI_API_KEY },
  });
  for (const result of [
    await unavailable.gateway.translate(translation),
    await unavailable.gateway.triageListing(listing),
    await fixture(undefined, {
      env: { ...env, AI_PROVIDER_DRAFT_LISTING: 'unknown' },
    }).gateway.draftListing(draft),
    await fixture(undefined, {
      env: { ...env, AI_MODEL_DRAFT_LISTING: 'unpriced' },
    }).gateway.draftListing(draft),
    await fixture(undefined, { env: {} }).gateway.draftListing(draft),
  ])
    assert.deepEqual(result, { ok: false, code: 'UNAVAILABLE' });
  const invalid = fixture();
  for (const result of [
    await invalid.gateway.translate({ ...translation, to: 'fa' }),
    await invalid.gateway.triageListing({
      ...listing,
      imageUrl: 'http://localhost/image',
    }),
    await invalid.gateway.draftListing({ ...draft, sellerText: ' ' }),
    await invalid.gateway.draftListing({
      ...draft,
      userId: 'service:translation',
    }),
  ])
    assert.deepEqual(result, { ok: false, code: 'INVALID_INPUT' });
  assert.equal(
    invalid.reservations.length + unavailable.reservations.length,
    0
  );
  assert.deepEqual(
    await enhanceProductBeforeApproval({ ...listing, id: 'synthetic' }),
    { enhanced: false }
  );

  const denied = fixture(undefined, {
    reserve: async () => {
      throw new AIBudgetError('LIMIT_EXCEEDED', 'synthetic');
    },
  });
  assert.deepEqual(await denied.gateway.translate(translation), {
    ok: false,
    code: 'LIMIT_EXCEEDED',
  });
  assert.equal(denied.model.doGenerateCalls.length, 0);
  assert.equal(denied.records.length, 0);

  const malformed = fixture(async () =>
    response({ ...output, extra: 'private' })
  );
  assert.deepEqual(await malformed.gateway.translate(translation), {
    ok: false,
    code: 'INVALID_OUTPUT',
  });
  assert.equal(malformed.model.doGenerateCalls.length, 1);
  assert.deepEqual(malformed.records, [
    {
      id: '1',
      dispatched: true,
      provider: 'openai',
      model: env.AI_MODEL_TRANSLATE,
      promptVersion: 'translate.v1',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 0.0004,
      latencyMs: malformed.records[0].latencyMs,
      success: false,
    },
  ]);
  assert.ok(malformed.records[0].latencyMs >= 0);
  assert.equal(malformed.reservations[0].actorId, 'service:translation');
  assert.equal(malformed.reservations[0].kind, 'translation');

  const attribute = { value: null, uncertain: true };
  const validDraft = {
    titleFa: 'کاسه',
    titleEn: 'Bowl',
    descriptionFa: 'سفال '.repeat(60),
    descriptionEn: 'Pottery bowl',
    attributes: {
      material: attribute,
      technique: attribute,
      region: attribute,
      dimensions: attribute,
      care: attribute,
    },
    category: 'ceramics' as const,
    tagsFa: [],
    tagsEn: [],
    photoTips: [],
    unsupportedClaims: [],
  };
  const drafting = fixture(async () => response(validDraft));
  assert.deepEqual(
    draftSuggestions({
      ...validDraft,
      attributes: {
        ...validDraft.attributes,
        material: { value: 'رس', uncertain: false },
        technique: { value: null, uncertain: false },
        region: { value: 'حدس', uncertain: true },
      },
      tagsFa: ['کاسه', 'سفال'],
      unsupportedClaims: ['unsupported'],
    }),
    {
      fields: {
        title: 'کاسه',
        description: validDraft.descriptionFa.trim(),
        category: 'ceramics',
        material: 'رس',
        tags: 'کاسه، سفال',
      },
      photoTips: [],
    }
  );
  const photos = [
    { mediaType: 'image/jpeg' as const, data: new Uint8Array([255, 216, 255]) },
  ];
  assert.deepEqual(await drafting.gateway.draftListing({ ...draft, photos }), {
    ok: true,
    data: validDraft,
  });
  assert.equal(drafting.records[0].model, 'gpt-6.2-sol');
  assert.equal(drafting.records[0].promptVersion, 'draft-listing.v1');
  assert.equal(drafting.model.doGenerateCalls[0].responseFormat?.type, 'json');
  const [, ...messages] = drafting.model.doGenerateCalls[0].prompt;
  const expected = [
    {
      role: 'user',
      content: [
        { type: 'text', text: draft.sellerText },
        {
          type: 'file',
          mediaType: photos[0].mediaType,
          data: { type: 'data', data: photos[0].data },
        },
      ],
    },
  ];
  assert.deepEqual(
    JSON.parse(JSON.stringify(messages)),
    JSON.parse(JSON.stringify(expected))
  );
  const badDraft = fixture(async () =>
    response({ ...validDraft, descriptionFa: 'کوتاه' })
  );
  assert.deepEqual(await badDraft.gateway.draftListing(draft), {
    ok: false,
    code: 'INVALID_OUTPUT',
  });

  const badAssessment = fixture(async () =>
    response({
      status: 'APPROVED',
      confidence: 120,
      reasons: ['ok'],
      reasons_fa: ['خوب'],
    })
  );
  assert.deepEqual(await badAssessment.gateway.triageListing(listing), {
    ok: false,
    code: 'INVALID_OUTPUT',
  });

  let attempts = 0;
  const retried = fixture(async () => {
    attempts++;
    assert.equal(retried.reservations.length, attempts);
    assert.equal(retried.records.length, attempts - 1);
    if (attempts === 1) throw transient();
    return response(output);
  });
  assert.deepEqual(await retried.gateway.translate(translation), {
    ok: true,
    data: output,
  });
  assert.deepEqual(
    retried.records.map(x => [x.id, x.success, x.costUsd]),
    [
      ['1', false, null],
      ['2', true, 0.0004],
    ]
  );
  assert.equal(attempts, 2);

  let admissions = 0;
  const retryDenied = fixture(
    async () => {
      throw transient();
    },
    {
      reserve: async () => {
        if (++admissions === 2)
          throw new AIBudgetError('LIMIT_EXCEEDED', 'synthetic');
        return retried.reservations[0];
      },
    }
  );
  assert.deepEqual(await retryDenied.gateway.translate(translation), {
    ok: false,
    code: 'LIMIT_EXCEEDED',
  });
  assert.equal(retryDenied.model.doGenerateCalls.length, 1);
  assert.equal(admissions, 2);

  const timeout = fixture(async () => new Promise<never>(() => {}), {
    timeoutMs: 30,
  });
  assert.deepEqual(await timeout.gateway.translate(translation), {
    ok: false,
    code: 'TIMEOUT',
  });
  assert.equal(timeout.reservations.length, 2);
  assert.equal(timeout.model.doGenerateCalls.length, 2);
  assert.ok(
    timeout.model.doGenerateCalls.every(call => call.abortSignal?.aborted)
  );
  assert.deepEqual(
    timeout.records.map(x => [x.success, x.inputTokens, x.costUsd]),
    [
      [false, null, null],
      [false, null, null],
    ]
  );
  const controller = new AbortController();
  const cancelled = fixture(async () => {
    controller.abort();
    throw transient();
  });
  assert.deepEqual(
    await cancelled.gateway.translate(translation, controller.signal),
    { ok: false, code: 'CANCELLED' }
  );
  assert.equal(cancelled.reservations.length, 1);

  const lost = fixture(
    async () => {
      throw transient();
    },
    {
      settle: async () => {
        throw new Error('private database problem');
      },
    }
  );
  assert.deepEqual(await lost.gateway.translate(translation), {
    ok: false,
    code: 'TRACKING_FAILED',
  });
  assert.equal(lost.reservations.length, 1);
  const partial = fixture(async () => {
    const value = response(output);
    value.usage.outputTokens.total = undefined;
    return value;
  });
  assert.deepEqual(await partial.gateway.translate(translation), {
    ok: false,
    code: 'TRACKING_FAILED',
  });
  assert.equal(partial.records[0].costUsd, null);

  // Use the actual SDK adapter with an in-memory transport. An oversized
  // serialized prompt must stop at the count endpoint before generation.
  const paths: string[] = [];
  const limited = fixture(undefined, {
    model: (config, amount) =>
      openAIModel(config, amount, async (url, init) => {
        paths.push(new URL(String(url)).pathname);
        assert.equal(init?.redirect, 'error');
        return Response.json({
          object: 'response.input_tokens',
          input_tokens: 50000,
        });
      }),
  });
  assert.deepEqual(await limited.gateway.translate(translation), {
    ok: false,
    code: 'LIMIT_EXCEEDED',
  });
  assert.deepEqual(paths, ['/v1/responses/input_tokens']);

  assert.equal(limited.records[0].dispatched, false);
  assert.equal(limited.records[0].costUsd, 0);

  // Even if the transport ignores cancellation and returns a valid count
  // later, no generation may start after the reservation was released.
  for (const cancelAt of ['count', 'generation']) {
    const abort = new AbortController();
    const sent: string[] = [];
    const interrupted = fixture(undefined, {
      model: (config, amount) =>
        openAIModel(config, amount, async url => {
          const phase = String(url).endsWith('/input_tokens')
            ? 'count'
            : 'generation';
          sent.push(phase);
          if (phase === cancelAt) abort.abort();
          return Response.json({
            object: 'response.input_tokens',
            input_tokens: 100,
          });
        }),
    });
    assert.deepEqual(
      await interrupted.gateway.translate(translation, abort.signal),
      { ok: false, code: 'CANCELLED' }
    );
    await new Promise(resolve => setImmediate(resolve));
    const dispatched = cancelAt === 'generation';
    assert.deepEqual(sent, dispatched ? ['count', 'generation'] : ['count']);
    assert.equal(interrupted.records[0].dispatched, dispatched);
    assert.equal(interrupted.records[0].costUsd, dispatched ? null : 0);
  }

  const assessment = {
    status: 'APPROVED',
    confidence: 80,
    reasons: ['Pottery'],
    reasons_fa: ['سفال'],
  };
  const imageUrl =
    'https://res.cloudinary.com/example/image/upload/synthetic.jpg';
  const requests: string[] = [];
  const metadata = {
    categorySlug: 'ceramics',
    categoryName: 'Ceramics',
    facts: {
      material: 'گل رس',
      technique: 'Hand thrown',
      region: 'لالجین',
      dimensions: 'قطر ۲۰ سانتی‌متر',
      care: 'Wash by hand',
    },
    tags: ['آبی', 'changed "tag"'],
  };
  const triage = fixture(undefined, {
    model: (config, amount) =>
      openAIModel(config, amount, async (url, init) => {
        const path = new URL(String(url)).pathname;
        requests.push(path);
        const body = JSON.parse(String(init?.body));
        assert.equal(body.model, env.AI_MODEL_TRIAGE);
        assert.equal(body.text.format.type, 'json_schema');
        assert.deepEqual(JSON.parse(body.input.at(-1).content[0].text), {
          title: listing.title,
          description: listing.description,
          ...metadata,
        });
        assert.equal(body.input.at(-1).content[1].image_url, imageUrl);
        assert.equal(body.input.at(-1).content[1].detail, 'low');
        if (path.endsWith('/input_tokens'))
          return Response.json({
            object: 'response.input_tokens',
            input_tokens: 100,
          });
        assert.equal(body.store, false);
        assert.equal(body.service_tier, 'default');
        return Response.json({
          id: 'resp_synthetic',
          model: body.model,
          output: [
            {
              type: 'message',
              role: 'assistant',
              id: 'msg_synthetic',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify(assessment),
                  annotations: [],
                },
              ],
            },
          ],
          usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
        });
      }),
  });
  assert.deepEqual(
    await triage.gateway.triageListing({ ...listing, ...metadata, imageUrl }),
    { ok: true, data: assessment }
  );
  assert.deepEqual(requests, ['/v1/responses/input_tokens', '/v1/responses']);
  assert.equal(triage.records[0].costUsd, 0.00002);

  const replies = [
    ['Bowl'], // Partial batch
    ['Bowl', 'کاسه سفالی دست‌ساز ۱۲۳۴ (blue)'],
    ['کاسه', 'A handmade ceramic bowl'],
    ['Bowl', 'A handmade سفال bowl'],
  ];
  const batch = fixture(async () =>
    response({ translations: replies.shift() })
  );
  const translator = loadRoute<typeof import('../lib/translator')>(
    'lib/translator.ts',
    {
      crypto: await import('node:crypto'),
      './azure-translator': {},
      './ai/gateway': { ...batch.gateway, requireAIResult },
    },
    { env: { TRANSLATOR_PROVIDER: 'openai' } }
  );
  assert.equal(await translator.translateText('سفال', translation), 'سفال');
  const fields = await translator.translateProductFields(listing, 'fa', 'en');
  assert.equal(fields.title, listing.title);
  assert.equal(fields.description, listing.description);
  assert.equal(batch.reservations.length, 0);
  const signal = new AbortController().signal;
  for (let i = 0; i < 3; i++) {
    await assert.rejects(
      translator.translateProductForJob(listing, signal),
      /AI request failed/
    );
    assert.equal(batch.records[i].success, false);
  }
  const translated = await translator.translateProductForJob(listing, signal);
  assert.ok(translated && 'title' in translated);
  assert.equal(translated.title, 'Bowl');
  assert.equal(translated.description, 'A handmade سفال bowl');
  assert.equal(
    batch.reservations.length,
    4,
    'Only the job retries invalid translations'
  );
  const names = ['Kiara Kraft', 'SKU-۱۲۳ ۴۵۶'];
  const unchanged = fixture(async () => response({ translations: names }));
  assert.equal(
    (await unchanged.gateway.translate({ ...translation, texts: names })).ok,
    true
  );
  const reverse = fixture(async () => response({ translations: ['سفال'] }));
  assert.equal(
    (
      await reverse.gateway.translate({
        from: 'en',
        to: 'fa',
        texts: ['pottery'],
      })
    ).ok,
    true
  );
  console.log(
    '✓ AI gateway schemas, guarded generation, retries, timeout, cancellation, settlement and caller routing passed'
  );
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

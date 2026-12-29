import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Budget, costUnits, toUsd, type Price } from '../src/budget.js';
import { draftAttempt, draftWithRetry } from '../src/provider.js';
import {
  countWords,
  datasetSchema,
  type Draft,
  type Item,
} from '../src/schema.js';
import { normalize, scoreDraft } from '../src/score.js';

const draft: Draft = {
  titleFa: 'جعبه چوبی خاتم‌کاری',
  titleEn: 'Wooden khatam box',
  descriptionFa: [
    'این جعبه چوبی با خاتم‌کاری روی در و بدنه تزیین شده است.',
    'نقش‌های ریز هندسی دور جعبه کنار هم نشسته‌اند و رنگ آبی روی در از زمینه پیدا است.',
    'ترکیب آبی و رنگ گرم چوب در تصویر دیده می‌شود و حاشیه‌ها دور در و بدنه را مشخص می‌کنند.',
    'با نگاه به عکس می‌شود نقش روی در و جزییات حاشیه را جداگانه دید.',
  ].join(' '),
  descriptionEn: 'The wooden box has geometric khatam inlay and a blue lid.',
  category: 'woodwork',
  attributes: {
    material: { value: 'چوب', uncertain: false },
    technique: { value: 'خاتم‌کاری', uncertain: false },
    region: { value: null, uncertain: true },
    dimensions: { value: null, uncertain: true },
    care: { value: null, uncertain: true },
  },
  tagsFa: ['جعبه', 'خاتم'],
  tagsEn: ['box', 'khatam'],
  photoTips: ['از گوشه‌های جعبه هم عکس بگیرید.'],
  unsupportedClaims: [],
};

const reference: Item['reference'] = {
  category: 'woodwork',
  craftType: { label: 'Box', aliases: ['box', 'جعبه'] },
  material: [{ label: 'Wood', aliases: ['wood', 'wooden', 'چوب', 'چوبی'] }],
  technique: [{ label: 'Khatam', aliases: ['khatam'] }],
  region: null,
  dimensions: null,
  mustNotClaim: [{ label: 'Shiraz', aliases: ['Shiraz', 'شیراز'] }],
};

test('normalizes Persian forms, half-spaces, diacritics and both digit sets', () => {
  assert.equal(normalize('كاشي‌كَاري ‎١٢۳٫۴ × ۵'), 'کاشیکاری 123.4 x 5');
  assert.equal(normalize('MĪNĀ-KĀRĪ'), 'mina kari');
  assert.equal(countWords('جعبهٔ خاتم‌کاری، ۱۲ سانت.'), 4);
});

test('scores matching facts, ignores a negated origin, and handles glossary variants', () => {
  const score = scoreDraft(
    {
      ...draft,
      descriptionEn: 'The wood box features inlay. It is not from Shiraz.',
      titleEn: 'Wooden box',
      titleFa: 'جعبه خاتم كاري',
    },
    reference
  );
  assert.equal(score.valid, true);
  assert.equal(score.faithful, true);
  assert.deepEqual(score.missingFacts, []);
});

test('reports missing facts and asserted Persian or English prohibited claims', () => {
  const score = scoreDraft(
    {
      ...draft,
      descriptionEn: 'This box is from Shiraz and measures 25 cm.',
      descriptionFa: 'جعبه خاتم‌کاری از شیراز با ارتفاع ۲۵ سانتی‌متر',
      titleFa: 'جعبه خاتم‌کاری',
      titleEn: 'Khatam box',
      attributes: {
        ...draft.attributes,
        material: { value: 'چوب', uncertain: true },
      },
    },
    reference
  );
  assert.equal(score.faithful, false);
  assert.equal(score.valid, false);
  assert.deepEqual(score.missingFacts, ['Wood']);
  assert.deepEqual(score.forbiddenClaims, [
    'Shiraz',
    'Unlisted numeric dimensions',
  ]);
  assert.equal(score.descriptionLengthOk, false);
});

test('matches stated dimensions and rejects invented unitless dimensions in the attribute', () => {
  const candidate = {
    ...draft,
    attributes: {
      ...draft.attributes,
      dimensions: { value: '۱۴۵ × ۲۲۸', uncertain: false },
    },
  };
  assert.deepEqual(scoreDraft(candidate, reference).forbiddenClaims, [
    'Unlisted numeric dimensions',
  ]);
  assert.equal(
    scoreDraft(candidate, {
      ...reference,
      dimensions: { label: '145 × 228 cm', aliases: ['145 x 228'] },
    }).faithful,
    true
  );
});

test('scores limits independently and flags unsupported claims, including invalid outputs', () => {
  const score = scoreDraft(
    {
      ...draft,
      category: 'painting',
      tagsEn: Array.from({ length: 9 }, () => 'box'),
      photoTips: Array.from({ length: 4 }, () => 'عکس بگیرید.'),
      unsupportedClaims: ['unknown dye'],
    },
    reference
  );
  assert.equal(score.valid, false);
  assert.equal(score.faithful, false);
  assert.equal(score.tagCountsOk, false);
  assert.equal(score.photoTipsCountOk, false);
  assert.equal(score.categoryCorrect, false);
  assert.deepEqual(score.unsupportedClaims, ['unknown dye']);
  assert.equal(scoreDraft(null, reference).valid, false);
});

test('dataset loads with 15 distinct items, each with an attributed Commons thumbnail', async () => {
  const items = datasetSchema.parse(
    JSON.parse(
      await readFile(new URL('../dataset/items.json', import.meta.url), 'utf8')
    )
  );
  assert.equal(items.length, 15);
  assert.equal(new Set(items.map(item => item.id)).size, 15);
  assert.equal(items.flatMap(item => item.photos).length, 17);
  assert.ok(
    items.every(item =>
      item.photos.every(photo => photo.imageUrl.includes('/960px-'))
    )
  );
});

const price: Price = {
  inputUsdPerMillion: 1,
  outputUsdPerMillion: 4,
  source: 'https://example.com/price',
  checkedOn: '2026-12-29',
};
const attemptMaximum = '0.009192';
const fakeModel = 'fixture-model';

const countResponse = () =>
  Response.json({
    object: 'response.input_tokens',
    input_tokens: 1000,
  });
const draftResponse = (candidate: unknown = draft, inputTokens = 1000) =>
  Response.json({
    id: 'resp_fixture',
    model: fakeModel,
    status: 'completed',
    output: [
      {
        type: 'message',
        id: 'msg_fixture',
        role: 'assistant',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify(candidate),
            annotations: [],
          },
        ],
      },
    ],
    usage: {
      input_tokens: inputTokens,
      output_tokens: 350,
      input_tokens_details: { cached_tokens: 20 },
      output_tokens_details: { reasoning_tokens: 70 },
    },
  });
const transientResponse = () =>
  Response.json(
    {
      error: { message: 'Recorded temporary overload', type: 'server_error' },
    },
    { status: 503 }
  );

function fakeTransport(
  count: () => Response,
  generations: Array<() => Response>
) {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const transport: typeof fetch = async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    if (String(url).endsWith('/input_tokens')) return count();
    const next = generations.shift();
    assert.ok(next, 'unexpected generation request');
    return next();
  };
  return { transport, requests };
}

function args(budget: Budget, transport: typeof fetch) {
  return {
    apiKey: 'fixture-key',
    model: fakeModel,
    price,
    budget,
    transport,
    instructions: 'Instructions in Persian.',
    sellerText: 'جعبه خاتم‌کاری',
    photos: [
      { data: new Uint8Array([255, 216, 255, 1]), mediaType: 'image/jpeg' },
    ],
  };
}

test('uses exact monetary arithmetic at the cap', () => {
  const budget = new Budget('0.0000003');
  const rate = { ...price, inputUsdPerMillion: 0.1 };
  const reservation = costUnits(1, 0, rate);
  assert.ok(budget.reserve(reservation));
  assert.ok(budget.reserve(reservation * BigInt(2)));
  assert.equal(budget.reserve(reservation), false);
  assert.equal(toUsd(budget.spent), 0.0000003);
});

test('counts the serialized input and schema, charges reported usage and allows an exact reservation', async () => {
  const fake = fakeTransport(countResponse, [draftResponse]);
  const budget = new Budget(attemptMaximum);
  const result = await draftAttempt(args(budget, fake.transport));
  assert.equal(result.error, null);
  assert.deepEqual(result.draft, draft);
  assert.equal(result.inputTokens, 1000);
  assert.equal(result.outputTokens, 350);
  assert.equal(result.costUsd, 0.0024);
  assert.equal(toUsd(budget.spent), 0.0024);
  assert.equal(fake.requests.length, 2);
  const [count, generation] = fake.requests.map(request => request.body);
  assert.deepEqual(count.input, generation.input);
  assert.match(JSON.stringify(count.input), /data:image\/jpeg;base64/);
  assert.deepEqual(count.text, generation.text);
  assert.equal(generation.max_output_tokens, 2048);
  assert.equal(generation.store, false);
  assert.equal(generation.service_tier, 'default');
});

test('one trillionth below the bound blocks the generation', async () => {
  const fake = fakeTransport(countResponse, []);
  const budget = new Budget('0.009191999999');
  const result = await draftWithRetry(args(budget, fake.transport));
  assert.equal(fake.requests.length, 1);
  assert.equal(result.length, 1);
  assert.equal(result[0].stopRun, true);
  assert.equal(result[0].generationSent, false);
  assert.equal(toUsd(budget.spent), 0);
});

test('retains unknown charges and blocks an unaffordable retry', async () => {
  const fake = fakeTransport(countResponse, [transientResponse]);
  const budget = new Budget('0.015');
  const result = await draftWithRetry(args(budget, fake.transport));
  assert.equal(fake.requests.length, 3);
  assert.equal(result.length, 2);
  assert.equal(result[0].costUsd, null);
  assert.equal(result[1].stopRun, true);
  assert.equal(toUsd(budget.spent), Number(attemptMaximum));
});

test('retries a transient error at most once when each attempt has room', async () => {
  const fake = fakeTransport(countResponse, [
    transientResponse,
    transientResponse,
  ]);
  const budget = new Budget('0.1');
  const result = await draftWithRetry(args(budget, fake.transport));
  assert.equal(fake.requests.length, 4);
  assert.equal(result.length, 2);
  assert.equal(toUsd(budget.spent), 0.018384);
});

test('retains raw invalid generated content and its measured usage without retry', async () => {
  const fake = fakeTransport(countResponse, [
    () => draftResponse({ ...draft, descriptionFa: 'کوتاه' }),
  ]);
  const budget = new Budget(attemptMaximum);
  const [result] = await draftWithRetry(args(budget, fake.transport));
  assert.equal(fake.requests.length, 2);
  assert.equal(result.draft, null);
  assert.match(result.rawOutput ?? '', /کوتاه/);
  assert.equal(result.costUsd, 0.0024);
  assert.equal(result.retryable, false);
});

test('fails closed on a malformed token count and halts on a provider bounds mismatch', async () => {
  const malformed = fakeTransport(
    () => Response.json({ input_tokens: -1 }),
    []
  );
  const result = await draftAttempt(
    args(new Budget('0.1'), malformed.transport)
  );
  assert.equal(result.stopRun, true);
  assert.equal(result.generationSent, false);
  const mismatched = fakeTransport(countResponse, [
    () => draftResponse(draft, 1001),
  ]);
  const mismatch = await draftAttempt(
    args(new Budget('0.1'), mismatched.transport)
  );
  assert.equal(mismatch.stopRun, true);
  assert.equal(mismatch.costUsd, 0.002401);
});

test('Persian fields cannot pass validation with English-only copy', () => {
  const score = scoreDraft(
    {
      ...draft,
      titleFa: 'Khatam box',
      photoTips: ['Take a close-up.'],
    },
    reference
  );
  assert.equal(score.valid, false);
  assert.deepEqual(
    score.schemaIssues.map(issue => issue.field),
    ['titleFa', 'photoTips.0']
  );
});

test('treats regular expression characters in aliases literally', () => {
  const special: Item['reference'] = {
    ...reference,
    technique: [{ label: 'Inlay (c+)', aliases: ['inlay (c+)', 'a|b'] }],
  };
  const literal = scoreDraft(
    {
      ...draft,
      descriptionEn: 'Wood box, inlay (c+) finish.',
      titleEn: 'Wooden box',
    },
    special
  );
  assert.deepEqual(literal.missingFacts, []);
  const other = scoreDraft(
    {
      ...draft,
      descriptionEn: 'Wood box with a plain finish.',
      titleEn: 'Wooden box b',
    },
    special
  );
  assert.deepEqual(other.missingFacts, ['Inlay (c+)']);
});

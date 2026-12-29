import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Budget, priceSchema, toUsd, type Price } from './budget.js';
import { draftWithRetry } from './provider.js';
import { makeReport, type Result } from './report.js';
import { datasetSchema, type Item } from './schema.js';
import { scoreDraft } from './score.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const promptName = 'draft-listing.v1';
const cacheDir = join(root, '.cache');
const resultsDir = join(root, 'results');

const help = `Usage: node --import tsx src/run.ts --models a,b,c [--limit n] [--max-usd 3]

--models    Comma-separated OpenAI model IDs with entries in prices.json
--limit     Evaluate the first n items for each model (default: all)
--max-usd   Combined generation budget in USD (default: 3)
--help      Print this help

Reads a regular mode-600 file at ~/.config/kiarakraft/openai-eval.key.
OPENAI_EVAL_KEY_FILE overrides the file path.`;

async function loadApiKey(): Promise<string> {
  const path =
    process.env.OPENAI_EVAL_KEY_FILE ??
    join(homedir(), '.config/kiarakraft/openai-eval.key');
  try {
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
    try {
      const stat = await file.stat();
      if (
        !stat.isFile() ||
        (stat.mode & 0o7777) !== 0o600 ||
        stat.size > 4096
      ) {
        throw new Error();
      }
      const key = (await file.readFile('utf8')).trim();
      if (!/^[!-~]+$/.test(key)) throw new Error();
      return key;
    } finally {
      await file.close();
    }
  } catch {
    throw new Error(
      'Evaluation requires a readable, nonempty regular API key file with mode 600.'
    );
  }
}

function mediaType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
    return 'image/jpeg';
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

async function fetchPhoto(photo: Item['photos'][number]) {
  const filename = createHash('sha256').update(photo.imageUrl).digest('hex');
  const path = join(cacheDir, filename);
  const cached = await readFile(path).catch(() => null);
  const cachedType = cached && mediaType(cached);
  if (cached && cachedType) return { data: cached, mediaType: cachedType };

  const response = await fetch(photo.imageUrl, {
    headers: {
      'User-Agent':
        'KiaraKraftEvaluation/1.0 (https://github.com/Kiara-Kraft/kiarakraft)',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(25_000),
  });
  const contentType = response.headers.get('content-type')?.split(';')[0];
  if (response.status !== 200 || !contentType?.startsWith('image/')) {
    await response.body?.cancel();
    throw new Error('Commons did not return an image.');
  }
  const data = Buffer.from(await response.arrayBuffer());
  const type = mediaType(data);
  if (type === null || type !== contentType)
    throw new Error('Unsupported Commons image format.');
  const temporary = `${path}.${randomUUID()}`;
  try {
    await writeFile(temporary, data, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return { data, mediaType: type };
}

function parseOutput(raw: string | null): unknown {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      models: { type: 'string' },
      limit: { type: 'string' },
      'max-usd': { type: 'string', default: '3' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(help);
    return;
  }
  const models = (values.models ?? '').split(',').map(model => model.trim());
  if (
    models.some(model => !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}$/.test(model)) ||
    new Set(models).size !== models.length
  ) {
    throw new Error(
      'Provide distinct model IDs using --models a,b,c. See --help.'
    );
  }
  const limit = values.limit === undefined ? Infinity : Number(values.limit);
  if (
    values.limit !== undefined &&
    (!/^\d+$/.test(values.limit) || !Number.isSafeInteger(limit) || limit < 1)
  ) {
    throw new Error('--limit must be a positive integer.');
  }
  const budget = new Budget(values['max-usd']);
  const [dataset, prompt, priceFile] = await Promise.all([
    readFile(join(root, 'dataset/items.json'), 'utf8'),
    readFile(join(root, `prompts/${promptName}.md`), 'utf8'),
    readFile(join(root, 'prices.json'), 'utf8'),
  ]);
  const items = datasetSchema.parse(JSON.parse(dataset)).slice(0, limit);
  const configured = JSON.parse(priceFile).models;
  const prices: Record<string, Price> = Object.create(null);
  for (const model of models) {
    const parsed = priceSchema.safeParse(
      configured && Object.hasOwn(configured, model) ? configured[model] : null
    );
    if (!parsed.success)
      throw new Error(
        `Fill in rates, source and checkedOn for ${model} in eval/prices.json.`
      );
    prices[model] = parsed.data;
  }
  const apiKey = await loadApiKey();
  await Promise.all([
    mkdir(cacheDir, { recursive: true }),
    mkdir(resultsDir, { recursive: true }),
  ]);

  const date = new Date().toISOString().replace(/:/g, '-');
  const results: Record<string, Result[]> = Object.fromEntries(
    models.map(model => [model, []])
  );
  let stopReason: string | null = null;
  let skippedStatus: 'budget-skipped' | 'stopped' = 'stopped';

  for (const item of items) {
    // Download each item once, then send identical bytes to each model.
    const photos = stopReason
      ? null
      : await Promise.all(item.photos.map(fetchPhoto)).catch(() => null);
    for (const model of models) {
      const blank = { itemId: item.id, attempts: [], score: null };
      if (stopReason || !photos) {
        results[model].push({
          ...blank,
          status: stopReason ? skippedStatus : 'input-error',
          error:
            stopReason ?? 'Could not load the Commons photos for this item.',
        });
        continue;
      }
      const attempts = await draftWithRetry({
        apiKey,
        model,
        price: prices[model],
        budget,
        instructions: prompt,
        sellerText: item.sellerText,
        photos,
      });
      const last = attempts[attempts.length - 1];
      const generated = attempts.some(attempt => attempt.generationSent);
      if (last.stopRun) {
        stopReason = last.error;
        if (last.error?.startsWith('Budget guard'))
          skippedStatus = 'budget-skipped';
      }
      const evaluated = generated || !last.stopRun;
      results[model].push({
        itemId: item.id,
        status: evaluated ? 'evaluated' : skippedStatus,
        attempts,
        score: evaluated
          ? scoreDraft(
              last.draft ?? parseOutput(last.rawOutput),
              item.reference
            )
          : null,
        error: last.error,
      });
    }
  }

  const summary = {
    date,
    prompt: promptName,
    maxUsd: toUsd(budget.limit),
    spentUsd: toUsd(budget.spent),
    stopReason,
  };
  await Promise.all([
    ...models.map(model =>
      writeFile(
        join(resultsDir, `${date}-${model}.json`),
        JSON.stringify(
          { ...summary, model, price: prices[model], results: results[model] },
          null,
          2
        ) + '\n',
        { flag: 'wx' }
      )
    ),
    writeFile(
      join(resultsDir, `${date}-report.md`),
      makeReport({ ...summary, items, models, results }),
      { flag: 'wx' }
    ),
  ]);
  if (stopReason) console.log(stopReason);
  console.log(`Report saved to eval/results/${date}-report.md.`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Evaluation failed.');
  process.exitCode = 1;
});

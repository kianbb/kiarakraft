import crypto from 'crypto';
import {
  translateText as translateAzureText,
  translateTexts,
} from './azure-translator';

type Provider = 'azure' | 'openai' | 'mock';

const PROVIDER = (process.env.TRANSLATOR_PROVIDER || 'azure') as Provider;
const DAILY_CHAR_LIMIT = parseInt(
  process.env.TRANSLATOR_DAILY_CHAR_LIMIT || '1000000'
); // 1M/day default
let dailyCount = 0;
let day = 0;

// Reserve before awaiting a provider so concurrent batches and single-text calls
// share the same process-local allowance. Durable dollar limits stay in each provider's adapter.
function reserveCharacters(length: number) {
  const today = Math.floor(Date.now() / 86_400_000);
  if (today !== day) {
    day = today;
    dailyCount = 0;
  }
  if (!(dailyCount + length <= DAILY_CHAR_LIMIT)) return false;
  dailyCount += length;
  return true;
}

// Simple in-memory LRU-ish cache for serverless runtime
const cache = new Map<string, string>();
const cacheKey = (text: string, from: string, to: string) =>
  `${from}:${to}:${crypto.createHash('sha1').update(text).digest('hex')}`;

export interface TranslateOptions {
  from: 'fa' | 'en';
  to: 'fa' | 'en';
}

export async function translateText(
  text: string,
  { from, to }: TranslateOptions
): Promise<string> {
  if (!text || from === to) return text;

  const key = cacheKey(text, from, to);
  const cached = cache.get(key);
  if (cached) return cached;

  if (
    (PROVIDER !== 'azure' && PROVIDER !== 'openai') ||
    !reserveCharacters(text.length)
  )
    return text;
  let translated: string;
  if (PROVIDER === 'openai') {
    const { translate } = await import('./ai/gateway');
    const result = await translate({ texts: [text], from, to });
    if (!result.ok) return text;
    translated = result.data.translations[0];
  } else {
    translated = await translateAzureText(text, to, from);
  }

  // Never cache a fallback as a successful translation; it must be retryable
  // after a budget/provider outage. Source text can legitimately be unchanged.
  if (translated === text) return text;

  // Basic cache with size cap
  cache.set(key, translated);
  if (cache.size > 500) {
    const firstKey = cache.keys().next().value as string | undefined;
    if (firstKey) cache.delete(firstKey);
  }

  return translated;
}

export async function translateProductFields(
  src: { title: string; description: string },
  from: 'fa' | 'en',
  to: 'fa' | 'en'
) {
  const [title, description] = await Promise.all([
    translateText(src.title, { from, to }),
    translateText(src.description, { from, to }),
  ]);
  return { title, description };
}

// Jobs must distinguish disabled translation from a transient provider failure.
// Propagate failures and observe the worker deadline for either paid provider.
export async function translateProductForJob(
  src: { title: string; description: string },
  signal: AbortSignal
) {
  if (PROVIDER === 'mock') return translateProductFields(src, 'fa', 'en');
  if (
    PROVIDER !== 'openai' &&
    (PROVIDER !== 'azure' || !process.env.AZURE_TRANSLATOR_KEY)
  )
    return null;
  signal.throwIfAborted();
  if (!reserveCharacters(src.title.length + src.description.length))
    return { deferUntil: new Date((day + 1) * 86_400_000) };
  if (PROVIDER === 'openai') {
    const { translate, requireAIResult } = await import('./ai/gateway');
    const result = await translate(
      { texts: [src.title, src.description], from: 'fa', to: 'en' },
      signal
    );
    if (
      !result.ok &&
      (result.code === 'UNAVAILABLE' || result.code === 'DISABLED')
    )
      return null;
    const [title, description] = requireAIResult(result, signal).translations;
    return { title, description };
  }
  const [title, description] = await translateTexts(
    [src.title, src.description],
    'en',
    'fa',
    undefined,
    signal
  );
  return { title, description };
}

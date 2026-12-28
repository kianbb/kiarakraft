import crypto from 'crypto';
import {
  translateText as translateAzureText,
  translateTexts,
} from './azure-translator';

type Provider = 'azure' | 'deepl' | 'openai' | 'mock';

const PROVIDER = (process.env.TRANSLATOR_PROVIDER || 'azure') as Provider;
const DAILY_CHAR_LIMIT = parseInt(
  process.env.TRANSLATOR_DAILY_CHAR_LIMIT || '1000000'
); // 1M/day default
let dailyCount = 0;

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

  // Additional process-local character throttle; durable spending reservations
  // are enforced inside the shared Azure adapter before every network request.
  if (text.length + dailyCount > DAILY_CHAR_LIMIT) {
    return text; // refuse translation beyond budget
  }

  let translated = text;

  if (PROVIDER === 'azure') {
    translated = await translateAzureText(text, to, from);
  } else if (PROVIDER === 'mock') {
    translated = text; // no-op for local dev
  } else {
    // Other providers can be added later
    translated = text;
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

  dailyCount += text.length;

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
// The strict Azure adapter propagates failures and observes the worker deadline.
export async function translateProductForJob(
  src: { title: string; description: string },
  signal: AbortSignal
) {
  if (PROVIDER === 'mock') return translateProductFields(src, 'fa', 'en');
  if (PROVIDER !== 'azure' || !process.env.AZURE_TRANSLATOR_KEY) return null;
  const [title, description] = await translateTexts(
    [src.title, src.description],
    'en',
    'fa',
    undefined,
    signal
  );
  return { title, description };
}

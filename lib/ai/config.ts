export type Task = 'draftListing' | 'translate' | 'triageListing';

const settings = {
  draftListing: {
    suffix: 'DRAFT_LISTING',
    defaultModel: 'gpt-6.2-sol',
    prompt: 'draft-listing.v1',
  },
  translate: {
    suffix: 'TRANSLATE',
    defaultModel: undefined,
    prompt: 'translate.v1',
  },
  triageListing: {
    suffix: 'TRIAGE',
    defaultModel: undefined,
    prompt: 'triage-listing.v1',
  },
} as const;

// Standard tier USD per million tokens from eval/prices.json, 2026-12-29.
// Use the full input rate even on cache hits, as in the evaluation.
const prices = new Map([
  ['gpt-6-luna', { input: 0.1, output: 0.5 }],
  ['gpt-6.1-terra', { input: 1, output: 5 }],
  ['gpt-6.2-sol', { input: 2, output: 10 }],
]);

export function taskConfig(
  task: Task,
  env: Record<string, string | undefined>
) {
  const { suffix, defaultModel, prompt } = settings[task];
  const provider = env[`AI_PROVIDER_${suffix}`]?.trim() || 'openai';
  const model = env[`AI_MODEL_${suffix}`]?.trim() || defaultModel;
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (provider !== 'openai' || !model || !apiKey) return null;
  const price = prices.get(model);
  if (!price) return null;
  return { provider, model, prompt, price, apiKey };
}

export type TaskConfig = NonNullable<ReturnType<typeof taskConfig>>;

export function costUsd(
  price: TaskConfig['price'],
  input: number,
  output: number
) {
  return (input * price.input + output * price.output) / 1_000_000;
}

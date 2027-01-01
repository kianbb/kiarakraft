import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  APICallError,
  generateText,
  NoObjectGeneratedError,
  Output,
  type LanguageModel,
  type LanguageModelUsage,
  type UserContent,
} from 'ai';
import { z } from 'zod';
import {
  AIBudgetError,
  hasAIBudgetConfig,
  reserveAICall,
  settleAICall,
} from '../ai-budget';
import { costUsd, taskConfig, type Task, type TaskConfig } from './config';
import { maxOutputTokens, openAIModel } from './openai';
import {
  draftInput,
  draftSchema,
  translationInput,
  translationOutput,
  triageInput,
  triageOutput,
} from './schemas';

type FailureCode =
  | AIBudgetError['code']
  | 'UNAVAILABLE'
  | 'INVALID_OUTPUT'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'PROVIDER_FAILED';
export type AIResult<T> =
  { ok: true; data: T } | { ok: false; code: FailureCode };
const failure = (code: FailureCode) => ({ ok: false, code }) as const;

// Existing job handlers distinguish disabled features from provider failures.
export function requireAIResult<T>(
  result: AIResult<T>,
  signal?: AbortSignal
): T {
  signal?.throwIfAborted();
  if (result.ok) return result.data;
  const code = result.code === 'UNAVAILABLE' ? 'DISABLED' : result.code;
  if (
    code === 'DISABLED' ||
    code === 'INVALID_INPUT' ||
    code === 'LIMIT_EXCEEDED' ||
    code === 'TRACKING_FAILED'
  )
    throw new AIBudgetError(code, 'AI request unavailable');
  throw new Error('AI request failed');
}

type Dependencies = {
  env: Record<string, string | undefined>;
  model: (
    config: TaskConfig,
    reservedUsd: number
  ) => {
    model: LanguageModel;
    readonly dispatched: boolean;
  };
  reserve: typeof reserveAICall;
  settle: typeof settleAICall;
  timeoutMs: number;
};

const count = z.int().nonnegative().max(2147483647);

export function listingDraftConfig(
  userId: string,
  env: Dependencies['env'] = process.env
) {
  const config = taskConfig('draftListing', env);
  if (
    !config ||
    !hasAIBudgetConfig(
      {
        userId,
        kind: 'text',
        purpose: 'draftListing',
        estimatedUsd: costUsd(config.price, 0, maxOutputTokens),
      },
      env
    )
  )
    return null;
  return { model: config.model, promptVersion: config.prompt };
}

export function createGateway({
  env,
  model,
  reserve,
  settle,
  timeoutMs,
}: Dependencies) {
  async function run<T>(
    task: Task,
    userId: string,
    content: UserContent,
    schema: z.ZodType<T>,
    signal?: AbortSignal
  ): Promise<AIResult<T>> {
    const config = taskConfig(task, env);
    if (!config) return failure('UNAVAILABLE');
    const { provider, model: modelId, prompt, price } = config;
    let system: string;
    try {
      system = await readFile(
        join(process.cwd(), 'lib/ai/prompts', prompt + '.md'),
        'utf8'
      );
    } catch {
      return failure('UNAVAILABLE');
    }
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted) return failure('CANCELLED');
      let reservation;
      try {
        reservation = await reserve({
          userId,
          kind: task === 'translate' ? 'translation' : 'text',
          purpose: task,
          // Even before counting the input, the output allowance must fit.
          estimatedUsd: costUsd(price, 0, maxOutputTokens),
        });
      } catch (error) {
        return failure(
          error instanceof AIBudgetError ? error.code : 'TRACKING_FAILED'
        );
      }

      const started = performance.now();
      const deadline = new AbortController();
      const timer = setTimeout(() => deadline.abort(), timeoutMs);
      const abortSignal = signal
        ? AbortSignal.any([signal, deadline.signal])
        : deadline.signal;
      let generation: ReturnType<typeof model> | undefined;
      let usage: LanguageModelUsage | undefined;
      let result: AIResult<T>;
      let retry = false;
      try {
        abortSignal.throwIfAborted();
        generation = model(config, reservation.reservedUsd);
        const response = await Promise.race([
          generateText({
            model: generation.model,
            system,
            messages: [{ role: 'user', content }],
            output: Output.object({ schema, name: task }),
            providerOptions: {
              openai: { serviceTier: 'default', store: false },
            },
            maxOutputTokens,
            maxRetries: 0,
            abortSignal,
            // An image URL is for the provider only. Never fetch it on the server.
            experimental_download: async items => items.map(() => null),
          }),
          new Promise<never>((_, reject) =>
            abortSignal.addEventListener(
              'abort',
              () => reject(abortSignal.reason),
              { once: true }
            )
          ),
        ]);
        usage = response.usage;
        result =
          response.finishReason === 'stop'
            ? { ok: true, data: response.output }
            : failure('INVALID_OUTPUT');
      } catch (error) {
        // Provider exceptions may contain private inputs and headers.
        if (NoObjectGeneratedError.isInstance(error)) {
          usage = error.usage;
          result = failure('INVALID_OUTPUT');
        } else if (signal?.aborted) {
          result = failure('CANCELLED');
        } else if (deadline.signal.aborted) {
          result = failure('TIMEOUT');
          retry = true;
        } else if (error instanceof AIBudgetError) {
          result = failure(error.code);
        } else {
          result = failure('PROVIDER_FAILED');
          retry = APICallError.isInstance(error) && error.isRetryable;
        }
      } finally {
        clearTimeout(timer);
      }

      const inputTokens = count.safeParse(usage?.inputTokens).data ?? null;
      const outputTokens = count.safeParse(usage?.outputTokens).data ?? null;
      const dispatched = generation?.dispatched ?? false;
      const cost =
        inputTokens !== null && outputTokens !== null
          ? costUsd(price, inputTokens, outputTokens)
          : null;
      if (cost === null && result.ok) result = failure('TRACKING_FAILED');
      if (cost !== null && cost > reservation.reservedUsd)
        result = failure('LIMIT_EXCEEDED');
      try {
        await settle(reservation, {
          provider,
          model: modelId,
          promptVersion: prompt,
          inputTokens,
          outputTokens,
          dispatched,
          costUsd: dispatched ? cost : 0,
          latencyMs: Math.round(performance.now() - started),
          success: result.ok,
        });
      } catch {
        return failure('TRACKING_FAILED');
      }
      if (!retry || attempt === 2) return result;
    }
  }

  return {
    async draftListing(
      input: z.input<typeof draftInput>,
      signal?: AbortSignal
    ) {
      const parsed = draftInput.safeParse(input);
      if (!parsed.success) return failure('INVALID_INPUT');
      const { userId, sellerText, photos } = parsed.data;
      return run(
        'draftListing',
        userId,
        [
          { type: 'text', text: sellerText },
          ...photos.map(photo => ({ type: 'file' as const, ...photo })),
        ],
        draftSchema,
        signal
      );
    },
    async translate(
      input: z.input<typeof translationInput>,
      signal?: AbortSignal
    ) {
      const parsed = translationInput.safeParse(input);
      if (!parsed.success) return failure('INVALID_INPUT');
      return run(
        'translate',
        'service:translation',
        JSON.stringify(parsed.data),
        translationOutput(parsed.data),
        signal
      );
    },
    async triageListing(
      input: z.input<typeof triageInput>,
      signal?: AbortSignal
    ) {
      const parsed = triageInput.safeParse(input);
      if (!parsed.success) return failure('INVALID_INPUT');
      const { userId, imageUrl, ...fields } = parsed.data;
      const content: UserContent = [
        { type: 'text', text: JSON.stringify(fields) },
      ];
      if (imageUrl)
        content.push({
          type: 'file',
          mediaType: 'image/*',
          providerOptions: { openai: { imageDetail: 'low' } },
          data: new URL(imageUrl),
        });
      return run('triageListing', userId, content, triageOutput, signal);
    },
  };
}

export const { draftListing, translate, triageListing } = createGateway({
  env: process.env,
  model: openAIModel,
  reserve: reserveAICall,
  settle: settleAICall,
  timeoutMs: 45_000,
});

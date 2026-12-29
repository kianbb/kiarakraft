import { createOpenAI } from '@ai-sdk/openai';
import {
  APICallError,
  generateText,
  NoObjectGeneratedError,
  Output,
  type LanguageModelUsage,
} from 'ai';
import { z } from 'zod';
import { Budget, costUnits, toUsd, type Price } from './budget.js';
import { draftSchema, type Draft } from './schema.js';

const endpoint = 'https://api.openai.com/v1/responses';
const maxOutputTokens = 2048;
const tokenCount = z.number().int().nonnegative();

type PhotoInput = { data: Uint8Array; mediaType: string };

export type Attempt = {
  draft: Draft | null;
  rawOutput: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  accountedUsd: number;
  generationSent: boolean;
  latencyMs: number;
  error: string | null;
  retryable: boolean;
  stopRun: boolean;
};

type Failure = Pick<Attempt, 'error' | 'retryable' | 'stopRun'>;

function statusFailure(label: string, status: number): Failure {
  return {
    error: `${label} returned HTTP ${status}.`,
    retryable: status === 408 || status === 429 || status >= 500,
    stopRun: false,
  };
}

export async function draftAttempt({
  apiKey,
  model,
  price,
  budget,
  instructions,
  sellerText,
  photos,
  transport = fetch,
}: {
  apiKey: string;
  model: string;
  price: Price;
  budget: Budget;
  instructions: string;
  sellerText: string;
  photos: PhotoInput[];
  transport?: typeof fetch;
}): Promise<Attempt> {
  const started = performance.now();
  const signal = AbortSignal.timeout(90_000);
  let draft: Draft | null = null;
  let rawOutput: string | null = null;
  let usage: LanguageModelUsage | undefined;
  let admitted: { inputTokens: number; maximum: bigint } | undefined;
  let failure: Failure = { error: null, retryable: false, stopRun: false };

  // Gate the SDK's actual serialized request so the count includes the same
  // model, instructions, inline photos and structured-output schema.
  const guardedFetch: typeof fetch = async (url, init) => {
    if (url !== endpoint || typeof init?.body !== 'string' || admitted) {
      failure = {
        error: 'Unexpected SDK request. Generation blocked.',
        retryable: false,
        stopRun: true,
      };
      throw new Error('Request blocked.');
    }
    const request = JSON.parse(init.body);
    if (
      request.model !== model ||
      request.max_output_tokens !== maxOutputTokens
    ) {
      failure = {
        error: 'Unexpected model or output limit. Generation blocked.',
        retryable: false,
        stopRun: true,
      };
      throw new Error('Request blocked.');
    }
    const { input, text, instructions, reasoning, truncation } = request;
    const countBody = {
      model,
      input,
      text,
      instructions,
      reasoning,
      truncation,
    };
    let counted: Response;
    try {
      counted = await transport(`${endpoint}/input_tokens`, {
        method: 'POST',
        headers: init.headers,
        body: JSON.stringify(countBody),
        redirect: 'error',
        signal,
      });
    } catch {
      failure = {
        error: 'Token-count request failed.',
        retryable: true,
        stopRun: false,
      };
      throw new Error('Token-count request failed.');
    }
    if (!counted.ok) {
      failure = statusFailure('Token-count endpoint', counted.status);
      throw new Error('Token-count request refused.');
    }
    // Treat an unusable count as a preflight failure.
    const payload: unknown = await counted.json().catch(() => null);
    const count = z
      .object({
        object: z.literal('response.input_tokens'),
        input_tokens: tokenCount.positive(),
      })
      .safeParse(payload);
    if (!count.success) {
      failure = {
        error: 'Token-count endpoint returned no valid input token count.',
        retryable: false,
        stopRun: true,
      };
      throw new Error('Token count unavailable.');
    }
    const inputTokens = count.data.input_tokens;
    const maximum = costUnits(inputTokens, maxOutputTokens, price);
    if (!budget.reserve(maximum)) {
      failure = {
        error: `Budget guard stopped the run. This attempt requires a USD ${toUsd(maximum)} reservation.`,
        retryable: false,
        stopRun: true,
      };
      throw new Error('Budget exhausted.');
    }
    admitted = { inputTokens, maximum };
    return transport(url, { ...init, redirect: 'error', signal });
  };

  const openai = createOpenAI({
    apiKey,
    baseURL: 'https://api.openai.com/v1',
    fetch: guardedFetch,
  });
  try {
    const result = await generateText({
      model: openai.responses(model),
      system: instructions,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: sellerText },
            ...photos.map(photo => ({
              type: 'file' as const,
              data: photo.data,
              mediaType: photo.mediaType,
            })),
          ],
        },
      ],
      providerOptions: { openai: { serviceTier: 'default', store: false } },
      output: Output.object({ schema: draftSchema, name: 'listing_draft' }),
      maxOutputTokens,
      maxRetries: 0,
      abortSignal: signal,
    });
    usage = result.usage;
    rawOutput = result.text;
    draft = result.output;
  } catch (error) {
    // SDK and HTTP errors can carry request headers or bodies. Save only
    // locally constructed messages and model-generated draft text.
    if (NoObjectGeneratedError.isInstance(error)) {
      usage = error.usage ?? usage;
      rawOutput = error.text ?? rawOutput;
      failure.error =
        error.finishReason === 'length'
          ? 'Draft reached the output token limit.'
          : 'Model returned no schema-valid draft.';
    } else if (failure.error === null) {
      if (APICallError.isInstance(error) && error.statusCode !== undefined) {
        failure = statusFailure('Generation', error.statusCode);
      } else {
        const retryable =
          signal.aborted ||
          (APICallError.isInstance(error) && error.isRetryable);
        failure = {
          error: 'Generation call failed.',
          retryable,
          stopRun: false,
        };
      }
    }
  }

  const input = tokenCount.safeParse(usage?.inputTokens);
  const output = tokenCount.safeParse(usage?.outputTokens);
  let costUsd: number | null = null;
  let accountedUsd = 0;
  if (admitted) {
    if (input.success && output.success) {
      const actual = costUnits(input.data, output.data, price);
      budget.settle(admitted.maximum, actual);
      costUsd = accountedUsd = toUsd(actual);
      if (input.data > admitted.inputTokens || output.data > maxOutputTokens) {
        failure = {
          error:
            'Provider usage exceeded the preflight token bounds. Run stopped.',
          retryable: false,
          stopRun: true,
        };
      }
    } else {
      // A timeout or missing usage can still correspond to a billed request.
      accountedUsd = toUsd(admitted.maximum);
      failure.error ??=
        'Provider did not return complete usage. Reservation retained.';
    }
  }

  return {
    draft,
    rawOutput,
    inputTokens: input.data ?? null,
    outputTokens: output.data ?? null,
    costUsd,
    accountedUsd,
    generationSent: admitted !== undefined,
    latencyMs: Math.round(performance.now() - started),
    ...failure,
  };
}

export async function draftWithRetry(
  args: Parameters<typeof draftAttempt>[0]
): Promise<Attempt[]> {
  const first = await draftAttempt(args);
  if (!first.retryable || first.stopRun) return [first];
  return [first, await draftAttempt(args)];
}

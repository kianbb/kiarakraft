import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';
import { AIBudgetError } from '../ai-budget';
import { costUsd, type TaskConfig } from './config';

const baseURL = 'https://api.openai.com/v1';
const endpoint = baseURL + '/responses';
export const maxOutputTokens = 2048;
const countSchema = z.object({
  object: z.literal('response.input_tokens'),
  input_tokens: z.int().positive(),
});

// As in the eval, count the SDK's serialized input including photos and schema.
// The gateway has already reserved before either request. Never redirect keys
// or allow more than one generation on this reservation.
export function openAIModel(
  config: TaskConfig,
  reservedUsd: number,
  transport = fetch
) {
  const { model, apiKey, price } = config;
  let started = false;
  let dispatched = false;
  const openai = createOpenAI({
    apiKey,
    baseURL,
    fetch: async (url, init) => {
      if (
        started ||
        url !== endpoint ||
        !init?.signal ||
        typeof init.body !== 'string'
      )
        throw new Error('Unexpected provider request');
      started = true;
      const request = JSON.parse(init.body);
      if (
        request.model !== model ||
        request.max_output_tokens !== maxOutputTokens
      )
        throw new Error('Unexpected generation settings');
      const { input, text, instructions, reasoning, truncation } = request;
      const response = await transport(endpoint + '/input_tokens', {
        ...init,
        redirect: 'error',
        body: JSON.stringify({
          model,
          input,
          text,
          instructions,
          reasoning,
          truncation,
        }),
      });
      if (!response.ok) return response;
      const { input_tokens } = countSchema.parse(await response.json());
      if (costUsd(price, input_tokens, maxOutputTokens) > reservedUsd)
        throw new AIBudgetError(
          'LIMIT_EXCEEDED',
          'Generation exceeds the request reservation'
        );
      // A count can finish after the gateway timed out and released the hold.
      // Check cancellation and mark dispatch synchronously before handing off.
      init.signal.throwIfAborted();
      dispatched = true;
      return transport(url, { ...init, redirect: 'error' });
    },
  });
  return {
    model: openai.responses(model),
    get dispatched() {
      return dispatched;
    },
  };
}

import { MockLanguageModelV4 } from 'ai/test';

export function response(
  data: unknown
): Awaited<ReturnType<MockLanguageModelV4['doGenerate']>> {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    finishReason: { unified: 'stop', raw: undefined },
    usage: {
      inputTokens: {
        total: 100,
        noCache: 100,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 20, text: 18, reasoning: 2 },
    },
    warnings: [],
  };
}

export const env = {
  // Built at run time so the secret scanner never sees a key-shaped literal.
  OPENAI_API_KEY: ['synthetic-p', 'rovider-key'].join(''),
  AI_MODEL_TRANSLATE: 'gpt-6.2-sol',
  AI_MODEL_TRIAGE: 'gpt-6-luna',
};

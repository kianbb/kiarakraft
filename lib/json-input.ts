import type { z } from 'zod';

export const INVALID_JSON = 'INVALID_JSON';

export class JsonInputError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 413 | 415,
    public readonly fields: Record<string, string> = {}
  ) {
    super(message);
  }
}

export class InvalidJsonError extends JsonInputError {
  constructor() {
    super(INVALID_JSON, 400);
  }
}

// A parser or decoder exception can contain submitted data. It stays here.
export async function readJsonBody(
  request: Pick<Request, 'body'>,
  maxBytes = Infinity
): Promise<unknown> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let size = 0;
  try {
    reader = request.body?.getReader();
    if (!reader) throw new InvalidJsonError();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode()) as unknown;
      size += value.byteLength;
      if (size > maxBytes) {
        // Cancel without waiting for an untrusted source's cancellation hook.
        void reader.cancel().catch(() => {});
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    throw new InvalidJsonError();
  } finally {
    reader?.releaseLock();
  }
  throw new JsonInputError('JSON input is too large', 413);
}

export async function readJsonObject(
  request: Pick<Request, 'body'>
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  try {
    const data = await readJsonBody(request);
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return { ok: true, data: data as Record<string, unknown> };
    }
  } catch (error) {
    if (!(error instanceof InvalidJsonError)) throw error;
  }
  return {
    ok: false,
    response: Response.json({ error: INVALID_JSON }, { status: 400 }),
  };
}

// Preserve the schema, content type and byte limits of bounded inputs.
export async function readJsonInput<T extends z.ZodType>(
  request: Pick<Request, 'headers' | 'body'>,
  schema: T,
  maxBytes: number
): Promise<z.output<T>> {
  const contentType = request.headers.get('content-type')?.split(';')[0].trim();
  if (contentType && contentType !== 'application/json') {
    throw new JsonInputError('Content-Type must be application/json', 415);
  }
  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength)) {
      throw new JsonInputError('Invalid Content-Length', 400);
    }
    if (Number(declaredLength) > maxBytes) {
      throw new JsonInputError('JSON input is too large', 413);
    }
  }
  const body = await readJsonBody(request, maxBytes);
  const result = schema.safeParse(body);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const path = issue.path.join('.') || 'body';
      if (!fields[path]) fields[path] = issue.message;
    }
    throw new JsonInputError('Invalid JSON data', 400, fields);
  }
  return result.data;
}

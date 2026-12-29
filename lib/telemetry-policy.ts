import type { Event } from '@sentry/nextjs';

type SentryOptions = Parameters<typeof import('@sentry/nextjs').init>[0];
type Span = NonNullable<Event['spans']>[number];

// Sentry 11 replaces sendDefaultPii with explicit collection controls.
export const telemetryPrivacyOptions = {
  traceLifecycle: 'static',
  sendClientReports: false,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: { request: false, response: false },
    httpBodies: [],
    urlQueryParams: false,
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    graphQL: { document: false, variables: false },
    stackFrameVariables: false,
    frameContextLines: 0,
  },
  beforeSend: redactTelemetryEvent,
  beforeSendTransaction: redactTelemetryEvent,
} satisfies Partial<SentryOptions>;

const email = /[\p{L}\p{N}._%+\-'’]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const phoneOrUuid =
  /(\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b)|(?<![\p{L}\p{N}])\+?\(?\p{Nd}(?:[\p{Nd}\p{Pd}\p{Zs}().\u200c]*\p{Nd})?\)?(?![\p{L}\p{N}])/giu;
const urlSuffix =
  /((?:[a-z][a-z\d+.-]*:\/\/|\/)[^\s?"'<>`#]*)[?#][^\s"'<>`]*/gi;
const bearer = /\bBearer[ \t]+[\w.~+/=-]+/gi;
const credential = /\b(?:sk-(?:proj-)?|re_)[a-z\d_-]{8,}\b/gi;
export const syntaxErrorMessage = 'Syntax error details omitted';
const parserErrorType =
  /^(?:SyntaxError|JSON(?:Parse|Syntax)?Error|entity\.parse\.failed)$/i;
const parserErrorCode = /^(?:ERR_JSON_PARSE|EJSONPARSE|INVALID_JSON)$/i;
const parserErrorText =
  /^\s*(?:Uncaught\s+)?SyntaxError\b\s*:|\b(?:JSON\.parse\s*:|JSON parse error\b|(?:failed|unable) to parse JSON\b|not valid JSON\b|Unexpected end of JSON input\b|(?:Unexpected|Expected|Unterminated|Bad|No number)[^\r\n]*\bin JSON at position \d)/i;

export function isParserError(
  message: unknown,
  type?: unknown,
  code?: unknown
): boolean {
  return (
    (typeof type === 'string' && parserErrorType.test(type)) ||
    (typeof code === 'string' && parserErrorCode.test(code)) ||
    (typeof message === 'string' && parserErrorText.test(message))
  );
}

export function redactTelemetryText(value: string): string;
export function redactTelemetryText(
  value: string | undefined
): string | undefined;
export function redactTelemetryText(value: string | undefined) {
  if (isParserError(value)) return syntaxErrorMessage;
  return value
    ?.replace(urlSuffix, '$1')
    .replace(bearer, 'Bearer [redacted]')
    .replace(credential, '[redacted credential]')
    .replace(email, '[redacted email]')
    .replace(phoneOrUuid, (match, uuid: string | undefined) =>
      !uuid && (match.match(/\p{Nd}/gu)?.length ?? 0) >= 7
        ? '[redacted phone]'
        : match
    );
}

export function redactTelemetrySpan(span: Span): Span {
  // Span attributes and link attributes can contain arbitrary application data.
  return {
    ...span,
    description: redactTelemetryText(span.description),
    data: {},
    links: undefined,
  };
}

const operationalTags = new Set(['component', 'runtime', 'jobId', 'jobType']);

export function redactTelemetryEvent<T extends Event>(event: T): T {
  delete event.user;
  delete event.request;
  delete event.extra;
  if (event.contexts) {
    const trace = event.contexts.trace;
    event.contexts = trace
      ? {
          trace: {
            trace_id: trace.trace_id,
            span_id: trace.span_id,
            parent_span_id: trace.parent_span_id,
            op: redactTelemetryText(trace.op),
            status: redactTelemetryText(trace.status),
            origin: trace.origin,
          },
        }
      : {};
  }
  if (event.tags) {
    event.tags = Object.fromEntries(
      Object.entries(event.tags)
        .filter(([key]) => operationalTags.has(key))
        .map(([key, value]) => [
          key,
          typeof value === 'string' ? redactTelemetryText(value) : value,
        ])
    );
  }

  event.message = redactTelemetryText(event.message);
  event.transaction = redactTelemetryText(event.transaction);
  const sampling = event.sdkProcessingMetadata?.dynamicSamplingContext;
  if (sampling?.transaction) {
    event.sdkProcessingMetadata = {
      ...event.sdkProcessingMetadata,
      dynamicSamplingContext: {
        ...sampling,
        transaction: redactTelemetryText(sampling.transaction),
      },
    };
  }
  if (event.logentry) {
    event.logentry = { message: redactTelemetryText(event.logentry.message) };
  }
  for (const exception of event.exception?.values ?? []) {
    exception.value = isParserError(exception.value, exception.type)
      ? syntaxErrorMessage
      : redactTelemetryText(exception.value);
    exception.type = redactTelemetryText(exception.type);
    if (exception.mechanism) delete exception.mechanism.data;
  }
  const stacks = [
    ...(event.exception?.values ?? []),
    ...(event.threads?.values ?? []),
  ];
  for (const { stacktrace } of stacks) {
    for (const frame of stacktrace?.frames ?? []) {
      frame.filename = redactTelemetryText(frame.filename);
      frame.abs_path = redactTelemetryText(frame.abs_path);
      delete frame.vars;
      delete frame.context_line;
      delete frame.pre_context;
      delete frame.post_context;
    }
  }
  event.breadcrumbs = event.breadcrumbs
    ?.filter(
      ({ category }) => category !== 'console' && !category?.startsWith('ui.')
    )
    .map(({ category, type, level, timestamp, message }) => ({
      category: redactTelemetryText(category),
      type,
      level,
      timestamp,
      message: redactTelemetryText(message),
    }));
  event.spans = event.spans?.map(redactTelemetrySpan);
  return event;
}

import {
  isParserError,
  redactTelemetryText,
  syntaxErrorMessage,
} from './telemetry-policy';

type Level = 'info' | 'warn' | 'error';
type Fields = Record<string, unknown>;

const privateField =
  /^(?:request|response|headers|authorization|proxyAuthorization|cookies?|setCookie|body|(?:request|response)Body|query(?:String|Params)?|password|email(?:Address)?|phone(?:Number)?|.*(?:token|secret|apiKey|payload))$/i;

function write(level: Level, event: string, fields: Fields = {}) {
  if (level === 'info' && process.env.NODE_ENV === 'production') return;

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event: redactTelemetryText(event),
  };
  let line: string;
  try {
    line = JSON.stringify({ ...entry, fields }, (key, value: unknown) => {
      if (privateField.test(key.replace(/[_.-]/g, ''))) return undefined;
      if (typeof value === 'string') return redactTelemetryText(value);
      if (value && typeof value === 'object') {
        const error = value as {
          name?: unknown;
          type?: unknown;
          code?: unknown;
          message?: unknown;
          value?: unknown;
        };
        if (
          isParserError(error.message ?? error.value, error.name, error.code) ||
          isParserError(undefined, error.type)
        ) {
          return { name: 'SyntaxError', message: syntaxErrorMessage };
        }
      }
      if (value instanceof Error)
        return { name: value.name, message: value.message };
      if (typeof value === 'bigint') return String(value);
      return value;
    });
  } catch {
    // Keep the event even if a field cannot be serialized.
    line = JSON.stringify({ ...entry, fields: {} });
  }
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else process.stdout.write(line + '\n');
}

export const log = {
  info: (event: string, fields?: Fields) => write('info', event, fields),
  warn: (event: string, fields?: Fields) => write('warn', event, fields),
  error: (event: string, fields?: Fields) => write('error', event, fields),
};

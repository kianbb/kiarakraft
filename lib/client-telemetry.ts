type Client = Pick<
  typeof import('@sentry/nextjs'),
  'captureException' | 'captureRouterTransitionStart'
>;

type Report = { error: unknown; source?: 'onerror' | 'onunhandledrejection' };

export const ignoreErrors = [
  'Non-Error promise rejection captured',
  'ResizeObserver loop limit exceeded',
  'NetworkError',
  'Failed to fetch',
  'ChunkLoadError',
  'Loading chunk',
];

// Sentry matches strings against the message and the type-prefixed message.
function ignored(error: unknown) {
  let text = '';
  if (typeof error === 'string') text = error;
  else if (error && typeof error === 'object') {
    try {
      const { name, message } = error as { name?: unknown; message?: unknown };
      if (typeof message === 'string')
        text = typeof name === 'string' ? `${name}: ${message}` : message;
    } catch {
      // A thrown object can have getters that throw.
      return false;
    }
  }
  return ignoreErrors.some(pattern => text.includes(pattern));
}

let client: Client | undefined;
let pending: Report[] | undefined;
const reported = new WeakSet<object>();

function capture({ error, source }: Report) {
  client?.captureException(
    error,
    source
      ? {
          mechanism: {
            handled: false,
            type: `auto.browser.global_handlers.${source}`,
          },
        }
      : undefined
  );
}

function report(entry: Report) {
  if (!client && (!pending || pending.length >= 10 || ignored(entry.error)))
    return;
  // React may replay an effect or surface the same exception to window.
  if (typeof entry.error === 'object' && entry.error !== null) {
    if (reported.has(entry.error)) return;
    reported.add(entry.error);
  }
  if (client) capture(entry);
  else pending?.push(entry);
}

export function reportClientError(error: unknown) {
  report({ error });
}

export function onRouterTransitionStart(url: string, navigationType: string) {
  client?.captureRouterTransitionStart(url, navigationType);
}

export function startClientTelemetry(load: () => Promise<Client>) {
  if (client || pending) return;
  pending = [];
  function onError(event: ErrorEvent) {
    report({ error: event.error ?? event.message, source: 'onerror' });
  }
  function onRejection(event: PromiseRejectionEvent) {
    const reason: unknown = event.reason;
    // Sentry ignores primitive promise rejections.
    if (
      reason === null ||
      (typeof reason !== 'object' && typeof reason !== 'function')
    )
      return;
    report({ error: reason, source: 'onunhandledrejection' });
  }
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  async function initialize() {
    try {
      client = await load();
    } catch {
      // An offline visitor may never fetch the SDK.
    } finally {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      const buffered = pending;
      pending = undefined;
      if (client) buffered?.forEach(capture);
    }
  }

  function schedule() {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(initialize);
    } else {
      window.setTimeout(initialize, 1000);
    }
  }
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
}

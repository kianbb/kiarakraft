import { publicContact } from '@/lib/public-contact';
import { isStagingDeployment } from '@/lib/deployment-policy';
import type { NextRequest } from 'next/server';
import { readJsonObject } from '@/lib/json-input';
import { withRateLimit, createRateLimiter } from '@/lib/rateLimit';
import { sendEmail } from '@/lib/email';
import { isValidFormEmail } from '@/lib/valid-email';
import { escapeHtml } from '@/lib/input-sanitization';

const contactRateLimit = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 5,
});

const submit = withRateLimit(contactRateLimit, async (req: NextRequest) => {
  if (isStagingDeployment())
    return Response.json({ error: 'PREVIEW_UNAVAILABLE' }, { status: 503 });
  const contentType = req.headers.get('content-type')?.split(';')[0].trim();
  let payload: Record<string, unknown>;

  if (contentType === 'application/json') {
    const json = await readJsonObject(req);
    if (!json.ok) return json.response;
    payload = json.data;
  } else if (contentType === 'application/x-www-form-urlencoded') {
    const form = await req.formData();
    payload = {
      name: form.get('name'),
      email: form.get('email'),
      message: form.get('message'),
    };
  } else {
    return Response.json({ error: 'UNSUPPORTED_TYPE' }, { status: 415 });
  }

  const name = typeof payload.name === 'string' ? payload.name : '';
  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  const message = typeof payload.message === 'string' ? payload.message : '';
  const fields = [];
  if (!name.trim() || name.length > 100 || /[\r\n]/.test(name))
    fields.push('name');
  if (!isValidFormEmail(email)) fields.push('email');
  if (!message.trim() || message.length < 10 || message.length > 2000)
    fields.push('message');
  if (fields.length) {
    return Response.json({ error: 'INVALID_FIELDS', fields }, { status: 400 });
  }

  const { email: recipient } = publicContact();
  if (!recipient)
    return Response.json({ error: 'SUPPORT_UNAVAILABLE' }, { status: 503 });

  // Keep user text out of mail headers. Escape only the HTML representation.
  const result = await sendEmail({
    to: recipient,
    subject: 'New contact message',
    text: `${name} <${email}>\n\n${message}`,
    html: `<p dir="auto">${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p>
      <div dir="auto" style="white-space: pre-wrap">${escapeHtml(message)}</div>`,
  });
  return result.success
    ? Response.json({ ok: true })
    : Response.json({ error: 'SEND_FAILED' }, { status: 500 });
});

export async function POST(req: NextRequest) {
  try {
    const response = await submit(req);
    if (response.status === 429) {
      return Response.json(
        { error: 'RATE_LIMITED' },
        { status: 429, headers: response.headers }
      );
    }
    return response;
  } catch {
    return Response.json({ error: 'SEND_FAILED' }, { status: 500 });
  }
}

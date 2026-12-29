import { Resend } from 'resend';
import { assertProviderAllowed } from '../deployment-policy';
import { recordTestEmail, writeDevelopmentEmail } from './local';

export type EmailMessage = {
  to: string | string[];
  subject: string;
  idempotencyKey?: string;
} & ({ html: string; text?: string } | { html?: string; text: string });

type EmailProvider = 'resend' | 'development' | 'test';

export type EmailResult =
  | { success: true; messageId: string; provider: EmailProvider }
  | { success: false; error: string };

const sender = 'noreply@kiarakraft.com';

function configuredProvider() {
  const { EMAIL_PROVIDER, NODE_ENV } = process.env;
  if (EMAIL_PROVIDER) return EMAIL_PROVIDER;
  if (NODE_ENV === 'development') return 'development';
  if (NODE_ENV === 'test') return 'test';
  return 'resend';
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  try {
    assertProviderAllowed('email');
    const { to, subject, html, text, idempotencyKey } = message;
    if (!html && !text) throw new Error('Email body is missing');

    const provider = configuredProvider();
    const isolated = process.env.KK_ISOLATED === '1';
    if (
      (provider === 'test' || provider === 'development') &&
      (process.env.NODE_ENV !== 'production' || isolated)
    ) {
      const messageId =
        provider === 'test'
          ? recordTestEmail(message)
          : await writeDevelopmentEmail(
              message,
              process.env.EMAIL_FROM || sender
            );
      return { success: true, provider, messageId };
    }

    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (provider === 'resend' && apiKey && !isolated) {
      const body = html ? { html, text } : { text: text ?? '' };
      const { data, error } = await new Resend(apiKey).emails.send(
        { from: sender, to: Array.isArray(to) ? to : [to], subject, ...body },
        { idempotencyKey }
      );
      if (!error && data?.id) {
        return { success: true, provider, messageId: data.id };
      }
    }
  } catch {
    // Provider failures may contain request bodies or credentials.
  }
  console.error('Email delivery failed');
  return { success: false, error: 'Email delivery failed' };
}

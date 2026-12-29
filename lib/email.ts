import type { ReactElement } from 'react';
import {
  sendEmail as deliverEmail,
  type EmailMessage,
  type EmailResult,
} from './email/adapter';

type TemplateEmail = Omit<EmailMessage, 'html' | 'text'> & {
  react: ReactElement;
  text?: string;
};

// Render the existing React templates before handing the message to the adapter.
export async function sendEmail(
  options: EmailMessage | TemplateEmail
): Promise<EmailResult> {
  if (!('react' in options)) return deliverEmail(options);

  try {
    const { react, ...message } = options;
    const { render } = await import('@react-email/render');
    return deliverEmail({ ...message, html: await render(react) });
  } catch {
    console.error('Email template rendering failed');
    return { success: false, error: 'Email delivery failed' };
  }
}

/**
 * Generate secure password reset token
 */
export function generateResetToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Get reset URL for password reset emails
 */
export function getResetUrl(token: string, locale: string = 'fa'): string {
  const baseUrl = process.env.PUBLIC_APP_BASE || 'http://localhost:3000';
  return `${baseUrl}/${locale}/reset-password?token=${token}`;
}

/**
 * Validate email address format
 */
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Rate limiting for email sending (in-memory, use Redis in production)
 */
const emailRateLimit = new Map<string, { count: number; resetTime: number }>();
const EMAIL_RATE_LIMIT = 3; // Max 3 emails per hour per email address
const EMAIL_RATE_WINDOW = 60 * 60 * 1000; // 1 hour

export function checkEmailRateLimit(email: string): {
  allowed: boolean;
  remaining: number;
  resetTime: number;
} {
  const now = Date.now();
  const key = email.toLowerCase();
  const existing = emailRateLimit.get(key);

  if (!existing || now > existing.resetTime) {
    const resetTime = now + EMAIL_RATE_WINDOW;
    emailRateLimit.set(key, { count: 1, resetTime });
    return { allowed: true, remaining: EMAIL_RATE_LIMIT - 1, resetTime };
  }

  if (existing.count >= EMAIL_RATE_LIMIT) {
    return { allowed: false, remaining: 0, resetTime: existing.resetTime };
  }

  existing.count++;
  return {
    allowed: true,
    remaining: EMAIL_RATE_LIMIT - existing.count,
    resetTime: existing.resetTime,
  };
}

// Cleanup old rate limit entries
setInterval(
  () => {
    const now = Date.now();
    const keysToDelete: string[] = [];

    emailRateLimit.forEach((data, key) => {
      if (now > data.resetTime) {
        keysToDelete.push(key);
      }
    });

    keysToDelete.forEach(key => emailRateLimit.delete(key));
  },
  5 * 60 * 1000
); // Cleanup every 5 minutes

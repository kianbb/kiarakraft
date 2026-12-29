import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EmailMessage } from './adapter';

const testEmails: Array<EmailMessage & { messageId: string }> = [];

export function recordTestEmail(message: EmailMessage): string {
  const messageId = randomUUID();
  testEmails.push({ ...structuredClone(message), messageId });
  return messageId;
}

export function getTestEmails() {
  return structuredClone(testEmails);
}

function encodeBody(content: string) {
  return (
    Buffer.from(content)
      .toString('base64')
      .match(/.{1,76}/g)
      ?.join('\r\n') ?? ''
  );
}

function mimePart(type: 'plain' | 'html', content: string) {
  return [
    `Content-Type: text/${type}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '',
    encodeBody(content),
  ];
}

export async function writeDevelopmentEmail(
  { to, subject, html, text }: EmailMessage,
  from: string
): Promise<string> {
  const recipients = Array.isArray(to) ? to : [to];
  if ([from, subject, ...recipients].some(value => /[\r\n]/.test(value))) {
    throw new Error('Invalid email header');
  }

  const messageId = randomUUID();
  // Ten Unicode code points fit in one RFC 2047 encoded word, even at four bytes each.
  const encodedSubject = (subject.match(/[\s\S]{1,10}/gu) ?? [])
    .map(part => `=?UTF-8?B?${Buffer.from(part).toString('base64')}?=`)
    .join('\r\n ');
  const lines = [
    `From: ${from}`,
    `To: ${recipients.join(',\r\n ')}`,
    `Subject: ${encodedSubject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${messageId}@kiarakraft.invalid>`,
    'MIME-Version: 1.0',
  ];
  if (html && text) {
    const boundary = `mail-${messageId}`;
    lines.push(
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      ...mimePart('plain', text),
      `--${boundary}`,
      ...mimePart('html', html),
      `--${boundary}--`
    );
  } else {
    lines.push(
      ...(html ? mimePart('html', html) : mimePart('plain', text ?? ''))
    );
  }

  const directory = join('.local', 'mail');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const pending = join(directory, `.${messageId}.tmp`);
  try {
    await writeFile(pending, lines.join('\r\n') + '\r\n', {
      flag: 'wx',
      mode: 0o600,
    });
    await rename(pending, join(directory, `${messageId}.eml`));
  } catch (error) {
    await rm(pending, { force: true });
    throw error;
  }
  return messageId;
}

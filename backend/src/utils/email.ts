import { env } from '../config/env';

type EmailProvider = 'brevo' | 'resend';

function activeEmailProvider(): EmailProvider | null {
  if (env.BREVO_API_KEY && env.MAIL_FROM) return 'brevo';
  if (env.RESEND_API_KEY && env.MAIL_FROM) return 'resend';
  return null;
}

export function isEmailConfigured(): boolean {
  return activeEmailProvider() !== null;
}

function parseFrom(from: string): { name: string; email: string } {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>\s]+)>\s*$/.exec(from);
  if (m) return { name: (m[1] ?? '').trim() || 'STORVA', email: m[2]! };
  return { name: 'STORVA', email: from.trim() };
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sends a transactional email using Brevo or Resend from environment variables.
 * Never logs API keys or secrets.
 */
export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ id?: string }> {
  const to = params.to.trim();
  const subject = params.subject.trim();
  if (!to || /[\r\n]/.test(to) || /[\r\n]/.test(subject)) {
    throw new Error('Invalid email header');
  }

  const provider = activeEmailProvider();
  if (!provider || !env.MAIL_FROM) {
    throw new Error('Email provider is not configured');
  }

  if (provider === 'brevo') {
    const sender = parseFrom(env.MAIL_FROM);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY!,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: to }],
        subject,
        htmlContent: params.html,
        textContent: params.text,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`Brevo email delivery failed (${res.status})`);
    }
    return (await res.json().catch(() => ({}))) as { id?: string };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY!}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject,
      html: params.html,
      text: params.text,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Resend email delivery failed (${res.status})`);
  }
  return (await res.json().catch(() => ({}))) as { id?: string };
}

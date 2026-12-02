import { Injectable } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

export function configured() {
  return !!process.env.MAIL_HOST;
}

export function emailFailureDiagnostic(error: unknown): string {
  const e = error as { responseCode?: unknown; code?: unknown } | null;
  if (typeof e?.responseCode === 'number' && Number.isInteger(e.responseCode))
    return `SMTP ${e.responseCode}`;
  if (typeof e?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(e.code)) return e.code;
  return 'Unknown SMTP error; check mail configuration';
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[char];
  });
}

@Injectable()
export class EmailTransport {
  async send(to: string, subject: string, text: string) {
    if (!configured()) throw new Error('Email transport is not configured');
    const port = Number(process.env.MAIL_PORT);
    const transport = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD },
    });
    await transport.sendMail({
      from: process.env.MAIL_FROM,
      to,
      subject,
      text,
      html: `<p>${escapeHtml(text)}</p>`,
    });
  }
}

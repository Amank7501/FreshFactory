import { createTransport } from 'nodemailer';
import type { Env } from '../config/env.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  send(email: Email): Promise<void>;
}

export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

/** Works with Mailpit locally and any provider that offers SMTP. */
export function createSmtpSender(env: Env): EmailSender {
  const transport = createTransport(env.SMTP_URL, {
    from: env.EMAIL_FROM,
    connectionTimeout: 10_000,
    socketTimeout: 20_000,
  } as object);
  return {
    async send(email) {
      await transport.sendMail({ from: env.EMAIL_FROM, ...email });
    },
  };
}

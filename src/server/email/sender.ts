import nodemailer from "nodemailer";
import { Resend } from "resend";
import { env } from "@/lib/env";

export interface EmailSender {
  send(m: {
    to: string;
    subject: string;
    html: string;
    attachments?: { filename: string; content: Buffer; contentId: string }[];
    /** Same key → the provider sends once, so a retry after an unrecorded success is not a duplicate. */
    idempotencyKey?: string;
  }): Promise<void>;
}

export class ResendSender implements EmailSender {
  private client = new Resend(env.RESEND_API_KEY);

  async send(m: Parameters<EmailSender["send"]>[0]): Promise<void> {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new Error("Email not configured: set GMAIL_USER + GMAIL_APP_PASSWORD (or RESEND_API_KEY + EMAIL_FROM)");
    const { error } = await this.client.emails.send({
      from: env.EMAIL_FROM,
      to: m.to,
      subject: m.subject,
      html: m.html,
      attachments: m.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: "image/png",
        contentId: a.contentId,
      })),
    }, m.idempotencyKey ? { idempotencyKey: m.idempotencyKey } : undefined);
    if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
  }
}

/** Sends from a Gmail account with an app password: no domain needed, about 500 emails a day. */
export class GmailSender implements EmailSender {
  private transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    // The defaults wait for minutes; fail fast and let the outbox try again later.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "") },
  });

  async send(m: Parameters<EmailSender["send"]>[0]): Promise<void> {
    try {
      await this.transport.sendMail({
        from: { name: "ONE·26 Rekindle", address: env.GMAIL_USER! },
        to: m.to,
        subject: m.subject,
        html: m.html,
        attachments: m.attachments?.map((a) => ({
          filename: a.filename, content: a.content, contentType: "image/png", cid: a.contentId,
        })),
        // Gmail has no idempotency keys; the outbox still sends each row once on success.
        headers: m.idempotencyKey ? { "X-Entity-Ref-ID": m.idempotencyKey } : undefined,
      });
    } catch (e) {
      throw new Error(`Gmail: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

let override: EmailSender | null = null;
let singleton: EmailSender | null = null;

export function setEmailSenderForTests(s: EmailSender | null): void {
  override = s;
}

/** Test override if set; Gmail when its keys are set; otherwise Resend. */
export function getEmailSender(): EmailSender {
  if (override) return override;
  return (singleton ??= env.GMAIL_USER && env.GMAIL_APP_PASSWORD ? new GmailSender() : new ResendSender());
}

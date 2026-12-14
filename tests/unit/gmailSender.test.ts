import { afterEach, expect, test, vi } from "vitest";

// The real nodemailer builds the message; only the network is replaced.
const sent: string[] = [];
const options: object[] = [];
vi.mock("nodemailer", async (original) => {
  const real = (await original<{ default: typeof import("nodemailer") }>()).default;
  return {
    default: {
      createTransport: (o: object) => {
        options.push(o);
        const t = real.createTransport({ streamTransport: true, buffer: true });
        return { sendMail: async (m: object) => { sent.push(String((await t.sendMail(m)).message)); } };
      },
    },
  };
});
import { resetEnvForTests } from "@/lib/env";
import { GmailSender } from "@/server/email/sender";

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvForTests();
});

test("GmailSender builds a message with the inline QR image, and header injection stays inert", async () => {
  vi.stubEnv("GMAIL_USER", "box.office@example.com");
  vi.stubEnv("GMAIL_APP_PASSWORD", "abcd efgh ijkl mnop");
  resetEnvForTests();
  await new GmailSender().send({
    to: "asha@example.com",
    subject: "Tickets\r\nBcc: thief@example.com",
    html: '<img src="cid:ticket-1">',
    attachments: [{ filename: "ticket-1.png", content: Buffer.from("png"), contentId: "ticket-1" }],
    idempotencyKey: "outbox-1",
  });
  expect(sent).toHaveLength(1);
  const [headers] = sent[0].split("\r\n\r\n");
  expect(headers).toMatch(/^To: asha@example\.com$/m);
  expect(headers).toMatch(/^From: .*<box\.office@example\.com>$/m);
  expect(headers).not.toMatch(/^Bcc:/m);
  expect(sent[0]).toMatch(/^Content-ID: <ticket-1>$/im);
});

test("a stuck Gmail connection gives up within seconds, not minutes", () => {
  vi.stubEnv("GMAIL_USER", "box.office@example.com");
  vi.stubEnv("GMAIL_APP_PASSWORD", "abcd efgh ijkl mnop");
  resetEnvForTests();
  new GmailSender();
  expect(options.at(-1)).toMatchObject({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
});

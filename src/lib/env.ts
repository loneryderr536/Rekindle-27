import { z } from "zod";

const secret = z.string().min(1);

const envSchema = z.object({
  DATABASE_URL: secret,
  RAZORPAY_KEY_ID: secret,
  RAZORPAY_KEY_SECRET: secret,
  RAZORPAY_WEBHOOK_SECRET: secret,
  NEXT_PUBLIC_RAZORPAY_KEY_ID: secret,
  /** Resend (needs a verified domain to reach guests). Unused when the Gmail keys below are set. */
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  /**
   * Gmail sending, no domain needed: the Gmail address and a 16-character Google "app password"
   * (Google Account → Security → 2-Step Verification → App passwords). When both are set, every
   * email (tickets, payment notices) goes through Gmail instead of Resend.
   */
  GMAIL_USER: z.string().email().optional(),
  GMAIL_APP_PASSWORD: z.string().optional(),
  /**
   * Booking copy in Google Sheets (docs/backup/SETUP.md); off unless both are set. Plain strings: a
   * mistake here must only stop the backup, never the whole site.
   */
  BACKUP_SHEET_URL: z.string().optional(),
  BACKUP_SHEET_SECRET: z.string().optional(),
  /**
   * Where to email staff each time a guest submits a payment to verify; off unless set. A plain string: a
   * typo here must only stop these emails, never the whole site.
   */
  ADMIN_NOTIFY_EMAIL: z.string().optional(),
  TURNSTILE_SECRET: secret,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: secret,
  CRON_SECRET: secret,
  SESSION_SECRET: secret,
  APP_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: secret,
  /**
   * How guests pay. `upi` (default): pay the organiser's bank by UPI QR, enter the UTR, an admin
   * verifies it by hand (src/server/payments/upiManual.ts). `razorpay`: the Razorpay popup.
   */
  PAYMENT_MODE: z.enum(["upi", "razorpay"]).default("upi"),
  /** `razorpay` (default) or `fake` (E2E only: in-memory gateway, see src/server/payments/fakeGateway.ts). */
  PAYMENT_GATEWAY: z.enum(["razorpay", "fake"]).default("razorpay"),
  /** `supabase` (default) or `fake` (E2E only: in-memory guest sign-in, no Supabase calls). */
  GUEST_AUTH: z.enum(["supabase", "fake"]).default("supabase"),
  /** Escape hatch so E2E can run `next start` (NODE_ENV=production) with test modes. Ignored on Vercel. */
  ALLOW_TEST_MODES: z.string().optional(),
  /** Staging load runs only: "1" turns off the per-IP hold limits. Needs ALLOW_TEST_MODES=1 as well; refused in production otherwise. */
  LOAD_TEST_DISABLE_RATE_LIMIT: z.string().optional(),
  NODE_ENV: z.string().optional(),
  VERCEL: z.string().optional(),
}).superRefine((e, ctx) => {
  if (e.NODE_ENV !== "production") return;
  // Test modes in production would let anyone skip real payment or the bot check.
  const testModesAllowed = e.ALLOW_TEST_MODES === "1" && !e.VERCEL;
  const hint = "is not allowed when NODE_ENV=production";
  if (e.LOAD_TEST_DISABLE_RATE_LIMIT === "1" && !testModesAllowed) {
    ctx.addIssue({
      code: "custom",
      path: ["LOAD_TEST_DISABLE_RATE_LIMIT"],
      message: `LOAD_TEST_DISABLE_RATE_LIMIT=1 ${hint} without ALLOW_TEST_MODES=1 (and never on Vercel)`,
    });
  }
  if (testModesAllowed) return;
  if (e.PAYMENT_GATEWAY === "fake") {
    ctx.addIssue({ code: "custom", path: ["PAYMENT_GATEWAY"], message: `PAYMENT_GATEWAY=fake ${hint}` });
  }
  if (e.GUEST_AUTH === "fake") {
    ctx.addIssue({ code: "custom", path: ["GUEST_AUTH"], message: `GUEST_AUTH=fake ${hint}` });
  }
  if (e.TURNSTILE_SECRET === "test") {
    ctx.addIssue({ code: "custom", path: ["TURNSTILE_SECRET"], message: `TURNSTILE_SECRET=test ${hint}` });
  }
});

export type Env = z.infer<typeof envSchema>;

/** Validates a source (usually process.env). Throws ZodError naming each bad key. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  return envSchema.parse(source);
}

/** True only for a staging load run: the flag AND ALLOW_TEST_MODES=1, never on Vercel. */
export function loadTestLimitsDisabled(e: Env): boolean {
  return e.LOAD_TEST_DISABLE_RATE_LIMIT === "1" && e.ALLOW_TEST_MODES === "1" && !e.VERCEL;
}

let cached: Env | undefined;

/** Test hook: forget the parsed env so the next read re-parses process.env. */
export function resetEnvForTests(): void {
  cached = undefined;
}

function getEnv(): Env {
  return (cached ??= parseEnv(process.env));
}

/** Lazily parsed process.env: nothing is validated until a key is read. */
export const env: Env = new Proxy({} as Env, {
  get: (_t, key) => getEnv()[key as keyof Env],
  has: (_t, key) => key in getEnv(),
  ownKeys: () => Reflect.ownKeys(getEnv()),
  getOwnPropertyDescriptor: (_t, key) => Reflect.getOwnPropertyDescriptor(getEnv(), key),
});

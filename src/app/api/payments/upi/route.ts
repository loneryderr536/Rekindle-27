import { createHash } from "node:crypto";
import { z } from "zod";
import { jsonError } from "@/lib/errors";
import { kickBackup } from "@/server/backup/kickBackup";
import { kickOutbox } from "@/server/email/kickOutbox";
import { submitUpiPayment } from "@/server/payments/upiManual";
import { readJson } from "@/server/scan/readJson";
import { clientIp } from "@/server/security/clientIp";
import { rateLimit, tooManyRequests } from "@/server/security/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Many guests can share one IP, so the tight limit is per booking link; the one per IP only stops scripts.
const IP_LIMIT = 300;
const BOOKING_LIMIT = 20;
const TOO_MANY = "Too many attempts, please wait a few minutes";
const WINDOW_SECONDS = 600;

// The access token goes in the body, not the URL, so it stays out of access logs.
const Input = z.object({ accessToken: z.string().min(1).max(100), utr: z.string().min(1).max(40) });

/** The guest has paid by UPI: records their UTR and puts the booking in the admin's verification queue. */
export async function POST(req: Request): Promise<Response> {
  try {
    const rl = await rateLimit(`upi-submit:ip:${clientIp(req)}`, IP_LIMIT, WINDOW_SECONDS);
    if (!rl.ok) return tooManyRequests(rl.retryAfter, TOO_MANY);
    const input = Input.parse(await readJson(req));
    // Hashed: the token opens the booking, so it must not sit in the counter table.
    const token = createHash("sha256").update(input.accessToken).digest("hex");
    const perBooking = await rateLimit(`upi-submit:token:${token}`, BOOKING_LIMIT, WINDOW_SECONDS);
    if (!perBooking.ok) return tooManyRequests(perBooking.retryAfter, TOO_MANY);
    const result = await submitUpiPayment(input);
    kickBackup();
    kickOutbox();
    return Response.json(result);
  } catch (e) {
    return jsonError(e);
  }
}

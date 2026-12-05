import { z } from "zod";
import { AppError, jsonError } from "@/lib/errors";
import { submitUpiPayment } from "@/server/payments/upiManual";
import { readJson } from "@/server/scan/readJson";
import { clientIp } from "@/server/security/clientIp";
import { rateLimit } from "@/server/security/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Guessing someone else's UTR needs their access token too; this limit just stops hammering.
const LIMIT = 20;
const WINDOW_SECONDS = 600;

// The access token goes in the body, not the URL, so it stays out of access logs.
const Input = z.object({ accessToken: z.string().min(1).max(100), utr: z.string().min(1).max(40) });

/** The guest has paid by UPI: records their UTR and puts the booking in the admin's verification queue. */
export async function POST(req: Request): Promise<Response> {
  try {
    const rl = await rateLimit(`upi-submit:ip:${clientIp(req)}`, LIMIT, WINDOW_SECONDS);
    if (!rl.ok) {
      const res = jsonError(new AppError("RATE_LIMITED", "Too many attempts, please wait a few minutes", 429));
      res.headers.set("Retry-After", String(rl.retryAfter));
      return res;
    }
    const input = Input.parse(await readJson(req));
    return Response.json(await submitUpiPayment(input));
  } catch (e) {
    return jsonError(e);
  }
}

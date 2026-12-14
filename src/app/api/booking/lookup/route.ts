import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { AppError, jsonError } from "@/lib/errors";
import { normalizeIndianPhone } from "@/lib/phone";
import { clientIp } from "@/server/security/clientIp";
import { rateLimit, tooManyRequests } from "@/server/security/rateLimit";

// Many guests can share one IP (a church, an office, a mobile carrier), so that limit only stops scripts.
// Guessing the phone number or email of a known booking code is stopped by the limit per code.
const IP_LIMIT = 300;
const CODE_LIMIT = 10;
const WINDOW_SECONDS = 600;

/** `contact` is the mobile number or email the guest booked with; `email` is the older field name. */
const LookupInput = z
  .object({
    publicCode: z.string().trim().min(1).max(64),
    contact: z.string().trim().min(1).max(320).optional(),
    email: z.string().trim().min(1).max(320).optional(),
  })
  .refine((v) => v.contact || v.email, "Enter your mobile number or email");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  try {
    const rl = await rateLimit(`lookup:ip:${clientIp(req)}`, IP_LIMIT, WINDOW_SECONDS);
    if (!rl.ok) return tooManyRequests(rl.retryAfter);
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      throw new AppError("VALIDATION", "Request body must be valid JSON", 400);
    }
    const input = LookupInput.parse(raw);
    const perCode = await rateLimit(`lookup:code:${input.publicCode.toUpperCase()}`, CODE_LIMIT, WINDOW_SECONDS);
    if (!perCode.ok) return tooManyRequests(perCode.retryAfter);
    const contact = (input.contact ?? input.email)!;
    const phone = contact.includes("@") ? null : normalizeIndianPhone(contact);
    const match = phone
      ? sql`phone = ${phone}`
      : sql`lower(trim(email)) = lower(${contact})`;
    const { rows } = await db.execute<{ access_token: string }>(sql`
      SELECT access_token FROM bookings
       WHERE public_code = upper(${input.publicCode}) AND ${match}`);
    if (!rows[0]) throw new AppError("NOT_FOUND", "No booking found for that code and mobile number or email", 404);
    return Response.json({ accessToken: rows[0].access_token });
  } catch (e) {
    return jsonError(e);
  }
}

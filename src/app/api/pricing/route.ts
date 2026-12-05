import { jsonError } from "@/lib/errors";
import { listPassOptions } from "@/server/seats/passOptions";
import { getDefaultTier } from "@/server/seats/defaultTier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The passes on sale (`tiers`, premium first, with seats left) for /register and /register/seats.
 * `pricePaise` is the default tier's price, kept for older clients.
 */
export async function GET(): Promise<Response> {
  try {
    const [tier, tiers] = await Promise.all([getDefaultTier(), listPassOptions()]);
    return Response.json({ pricePaise: tier.pricePaise, tiers }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

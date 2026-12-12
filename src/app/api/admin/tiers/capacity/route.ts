import { jsonError } from "@/lib/errors";
import { setTierCapacity, TierCapacity } from "@/server/admin/tiers";
import { requireRole } from "@/server/auth/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sets how many seats of one tier are on sale: `{ id, seats }`. */
export async function POST(req: Request): Promise<Response> {
  try {
    const session = await requireRole(req, ["admin"]);
    const body = TierCapacity.parse(await req.json().catch(() => null));
    return Response.json(await setTierCapacity(body, session.adminUserId));
  } catch (e) {
    return jsonError(e);
  }
}

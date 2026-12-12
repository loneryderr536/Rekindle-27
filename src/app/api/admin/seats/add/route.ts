import { jsonError } from "@/lib/errors";
import { AddTierSeats, addTierSeats } from "@/server/admin/tiers";
import { requireRole } from "@/server/auth/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Adds new seats to a tier: `{ tierId, count }`. */
export async function POST(req: Request): Promise<Response> {
  try {
    const session = await requireRole(req, ["admin"]);
    const body = AddTierSeats.parse(await req.json().catch(() => null));
    return Response.json(await addTierSeats(body, session.adminUserId));
  } catch (e) {
    return jsonError(e);
  }
}

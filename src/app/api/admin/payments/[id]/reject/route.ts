import { z } from "zod";
import { jsonError } from "@/lib/errors";
import { requireRole } from "@/server/auth/guard";
import { kickBackup } from "@/server/backup/kickBackup";
import { kickOutbox } from "@/server/email/kickOutbox";
import { readJson } from "@/server/scan/readJson";
import { rejectUpiPayment } from "@/server/payments/upiManual";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ id: z.uuid() });
const Body = z.object({ reason: z.string().trim().min(3).max(500) });

/** Admin: the UPI payment was not received. Frees the seats and tells the guest why. */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/payments/[id]/reject">): Promise<Response> {
  try {
    const session = await requireRole(req, ["admin"]);
    const { id } = Params.parse(await ctx.params);
    const { reason } = Body.parse(await readJson(req));
    await rejectUpiPayment(id, session.adminUserId, reason);
    kickOutbox();
    kickBackup();
    return Response.json({ ok: true, status: "rejected" });
  } catch (e) {
    return jsonError(e);
  }
}

import { z } from "zod";
import { jsonError } from "@/lib/errors";
import { requireRole } from "@/server/auth/guard";
import { kickBackup } from "@/server/backup/kickBackup";
import { kickOutbox } from "@/server/email/kickOutbox";
import { approveUpiPayment } from "@/server/payments/upiManual";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ id: z.uuid() });

/** Admin: the UPI payment is in the bank. Issues the tickets and emails them. */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/payments/[id]/approve">): Promise<Response> {
  try {
    const session = await requireRole(req, ["admin"]);
    const { id } = Params.parse(await ctx.params);
    await approveUpiPayment(id, session.adminUserId);
    kickOutbox();
    kickBackup();
    return Response.json({ ok: true, status: "paid" });
  } catch (e) {
    return jsonError(e);
  }
}

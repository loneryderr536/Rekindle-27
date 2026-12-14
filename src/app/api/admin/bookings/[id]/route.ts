import { z } from "zod";
import { jsonError } from "@/lib/errors";
import { deleteUnpaidBooking } from "@/server/admin/deleteBooking";
import { requireRole } from "@/server/auth/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Params = z.object({ id: z.uuid() });

/** Deletes an unpaid booking (409 NOT_DELETABLE for anything with a payment behind it). */
export async function DELETE(req: Request, ctx: RouteContext<"/api/admin/bookings/[id]">): Promise<Response> {
  try {
    const session = await requireRole(req, ["admin"]);
    const { id } = Params.parse(await ctx.params);
    return Response.json({ ok: true, ...(await deleteUnpaidBooking(id, session.adminUserId)) });
  } catch (e) {
    return jsonError(e);
  }
}

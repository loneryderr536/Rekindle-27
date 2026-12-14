import { jsonError } from "@/lib/errors";
import { CashSaleInput, issueCashSale } from "@/server/admin/seats";
import { requireRole } from "@/server/auth/guard";
import { kickBackup } from "@/server/backup/kickBackup";
import { kickOutbox } from "@/server/email/kickOutbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  try {
    const session = await requireRole(req, ["admin"]);
    const body = CashSaleInput.parse(await req.json().catch(() => null));
    const result = await issueCashSale(body, session.adminUserId);
    kickOutbox();
    kickBackup();
    return Response.json(result);
  } catch (e) {
    return jsonError(e);
  }
}

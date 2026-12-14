import { AppError, jsonError } from "@/lib/errors";
import { backupConfigured, syncBackup } from "@/server/backup/syncBackup";
import { recordJobRun } from "@/server/jobs/health";
import { assertCron } from "@/server/security/cronAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function run(req: Request): Promise<Response> {
  try {
    assertCron(req);
    let result;
    try {
      result = await syncBackup();
    } catch (e) {
      console.error(e);
      throw new AppError("BACKUP_FAILED", "The booking backup did not finish. It will be tried again.", 502);
    }
    if (backupConfigured()) await recordJobRun("backup");
    return Response.json(result);
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = run;
export const POST = run;

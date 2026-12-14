import { jsonError } from "@/lib/errors";
import { releaseExpiredHolds } from "@/server/jobs/cleanup";
import { recordJobRun } from "@/server/jobs/health";
import { assertCron } from "@/server/security/cronAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function run(req: Request): Promise<Response> {
  try {
    assertCron(req);
    const result = await releaseExpiredHolds();
    await recordJobRun("cleanup");
    return Response.json(result);
  } catch (e) {
    return jsonError(e);
  }
}

// Vercel Cron issues GET; POST is for external schedulers.
export const GET = run;
export const POST = run;

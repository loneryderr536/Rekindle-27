/**
 * Saves a full copy of the live bookings to backups/ on this computer (git-ignored, personal data).
 * Read-only. Usage: npm run db:snapshot:live   (connection comes from .env.live)
 */
import { mkdir, writeFile } from "node:fs/promises";

const { takeSnapshot } = await import("../src/server/backup/snapshot");
const { closeDb } = await import("../src/db/client");
try {
  const copy = await takeSnapshot();
  await mkdir("backups", { recursive: true, mode: 0o700 });
  const file = `backups/${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  await writeFile(file, JSON.stringify(copy, null, 1), { mode: 0o600, flag: "wx" });
  for (const [table, rows] of Object.entries(copy)) console.log(`${table}: ${rows.length}`);
  console.log(`Saved ${file}`);
} finally {
  await closeDb();
}

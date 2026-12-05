import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { sortPassOptions, type PassOption } from "@/lib/passes";

/**
 * Every tier that has seats, with how many are free right now (available, or held by a hold that has
 * run out), premium first. Tiers with no seats at all are left out, so an old unused tier never shows.
 */
export async function listPassOptions(now: Date = new Date()): Promise<PassOption[]> {
  const { rows } = await db.execute<{ id: string; name: string; price_paise: number; available: number }>(sql`
    SELECT t.id, t.name, t.price_paise,
           count(s.id) FILTER (WHERE s.status = 'available' OR (s.status = 'held' AND s.held_until <= ${now}))::int AS available
      FROM tiers t
      JOIN seats s ON s.tier_id = t.id
     GROUP BY t.id`);
  return sortPassOptions(rows.map((r) => ({ tierId: r.id, name: r.name, pricePaise: r.price_paise, available: r.available })));
}

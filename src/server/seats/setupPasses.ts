import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export type PassSetup = {
  silverSeats: number;
  regularSeats: number;
  silverPricePaise: number;
  regularPricePaise: number;
};

export type PassSetupReport = {
  totalSeats: number;
  silver: number;
  regular: number;
  /** Seats beyond silver + regular: blocked (not on sale) if still free. */
  blocked: number;
  /** Tiers that ended up with no seats and were removed. */
  removedTiers: string[];
  applied: boolean;
};

const SILVER = { name: "Silver", color: "#C0C7D1" };
const REGULAR = { name: "Regular", color: "#F9A90B" };

/**
 * Puts the venue on the two-pass plan in one transaction: the `silverSeats` seats closest to the
 * stage (smallest y, then x) become Silver, the next `regularSeats` become Regular, any extra free
 * seats are blocked, and tiers left with no seats are deleted. Regular becomes the default tier.
 * Re-running is safe. With `apply: false` it rolls back and only reports what would change.
 * Existing bookings are unaffected: each booking item keeps the pass name and price it was sold at.
 */
export async function setupPasses(p: PassSetup, opts: { apply: boolean }): Promise<PassSetupReport> {
  const rollback = new Error("dry run");
  let report: PassSetupReport | null = null;
  try {
    await db.transaction(async (tx) => {
      const upsert = async (t: { name: string; color: string }, pricePaise: number, sortOrder: number) => {
        const { rows } = await tx.execute<{ id: string }>(sql`
          SELECT id FROM tiers WHERE lower(name) = lower(${t.name}) FOR UPDATE`);
        if (rows[0]) {
          await tx.execute(sql`
            UPDATE tiers SET name = ${t.name}, price_paise = ${pricePaise}, sort_order = ${sortOrder} WHERE id = ${rows[0].id}`);
          return rows[0].id;
        }
        const { rows: made } = await tx.execute<{ id: string }>(sql`
          INSERT INTO tiers (name, price_paise, color, sort_order) VALUES (${t.name}, ${pricePaise}, ${t.color}, ${sortOrder})
          RETURNING id`);
        return made[0].id;
      };
      // Other tiers move out of the way first so Regular (sort 0) is the default tier.
      await tx.execute(sql`UPDATE tiers SET sort_order = sort_order + 100 WHERE lower(name) NOT IN ('silver', 'regular')`);
      const regularId = await upsert(REGULAR, p.regularPricePaise, 0);
      const silverId = await upsert(SILVER, p.silverPricePaise, 1);

      const { rows: seats } = await tx.execute<{ id: string; status: string }>(sql`
        SELECT id, status FROM seats ORDER BY y, x, section, row, number FOR UPDATE`);
      if (p.silverSeats + p.regularSeats > seats.length) {
        throw new Error(`Only ${seats.length} seats exist; cannot make ${p.silverSeats} Silver + ${p.regularSeats} Regular`);
      }
      const silver = seats.slice(0, p.silverSeats).map((s) => s.id);
      const regular = seats.slice(p.silverSeats, p.silverSeats + p.regularSeats).map((s) => s.id);
      const extra = seats.slice(p.silverSeats + p.regularSeats);
      if (silver.length) await tx.execute(sql`UPDATE seats SET tier_id = ${silverId} WHERE id = ANY(${sql.param(silver)}::uuid[])`);
      if (regular.length) await tx.execute(sql`UPDATE seats SET tier_id = ${regularId} WHERE id = ANY(${sql.param(regular)}::uuid[])`);
      const extraFree = extra.filter((s) => s.status === "available").map((s) => s.id);
      if (extra.length) {
        await tx.execute(sql`UPDATE seats SET tier_id = ${regularId} WHERE id = ANY(${sql.param(extra.map((s) => s.id))}::uuid[])`);
      }
      if (extraFree.length) {
        await tx.execute(sql`UPDATE seats SET status = 'blocked' WHERE id = ANY(${sql.param(extraFree)}::uuid[])`);
      }
      const { rows: removed } = await tx.execute<{ name: string }>(sql`
        DELETE FROM tiers t WHERE NOT EXISTS (SELECT 1 FROM seats s WHERE s.tier_id = t.id) RETURNING name`);

      report = {
        totalSeats: seats.length,
        silver: silver.length,
        regular: regular.length,
        blocked: extraFree.length,
        removedTiers: removed.map((r) => r.name),
        applied: opts.apply,
      };
      if (!opts.apply) throw rollback;
    });
  } catch (e) {
    if (e !== rollback) throw e;
  }
  return report!;
}

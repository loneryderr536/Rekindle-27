import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { seats, tiers, type Tier } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { logAudit } from "@/server/admin/audit";
import { assertSeatsExist, BulkSeatIds, lockSeats } from "@/server/admin/seats";
import type { Tx } from "@/server/tickets/tokens";

const Name = z.string().trim().min(1).max(40);
const PricePaise = z.number().int().min(100); // at least Rs 1
const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const TierCreate = z.object({ name: Name, pricePaise: PricePaise, color: Color });
export const TierUpdate = z
  .object({ name: Name, pricePaise: PricePaise, color: Color })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: unknown; cause?: { code?: unknown } };
  return (err.cause?.code ?? err.code) === "23505";
}

const nameTaken = () => new AppError("TIER_NAME_TAKEN", "A tier with this name already exists", 409);
const notFound = () => new AppError("TIER_NOT_FOUND", "Tier not found", 404);

export async function createTier(input: z.input<typeof TierCreate>, adminUserId: string): Promise<Tier> {
  const v = TierCreate.parse(input);
  try {
    return await db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ next: number }>(sql`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM tiers`);
      const [tier] = await tx.insert(tiers).values({ ...v, sortOrder: Number(rows[0].next) }).returning();
      await logAudit(adminUserId, "create_tier", { tierId: tier.id, new: v }, tx);
      return tier;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw nameTaken();
    throw e;
  }
}

export async function updateTier(
  id: string, input: z.input<typeof TierUpdate>, adminUserId: string,
): Promise<Tier> {
  const v = TierUpdate.parse(input);
  try {
    return await db.transaction(async (tx) => {
      const [old] = await tx.select().from(tiers).where(eq(tiers.id, id)).for("update");
      if (!old) throw notFound();
      const [tier] = await tx.update(tiers).set(v).where(eq(tiers.id, id)).returning();
      const before: Record<string, unknown> = {};
      for (const k of Object.keys(v) as (keyof typeof v)[]) before[k] = old[k];
      await logAudit(adminUserId, "update_tier", { tierId: id, old: before, new: v }, tx);
      return tier;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw nameTaken();
    throw e;
  }
}

/** Moves seats to another tier. All-or-nothing; held (even expired) or sold seats are refused. */
export async function assignSeatsToTier(seatIds: string[], tierId: string, adminUserId: string): Promise<{ assigned: string[] }> {
  const ids = BulkSeatIds.parse(seatIds);
  return db.transaction(async (tx) => {
    const [tier] = await tx.select({ id: tiers.id, name: tiers.name }).from(tiers).where(eq(tiers.id, tierId));
    if (!tier) throw notFound();
    assertSeatsExist(ids, await lockSeats(tx, ids));
    const { rows: locked } = await tx.execute<{ id: string }>(sql`
      SELECT id FROM seats WHERE id = ANY(${sql.param(ids)}::uuid[]) AND status IN ('held', 'sold')`);
    if (locked.length > 0) {
      throw new AppError("SEATS_LOCKED", "Held or sold seats cannot change tier", 409, { seatIds: locked.map((r) => r.id) });
    }
    await tx.execute(sql`UPDATE seats SET tier_id = ${tierId} WHERE id = ANY(${sql.param(ids)}::uuid[])`);
    await logAudit(adminUserId, "assign_tier", { tierId, tierName: tier.name, seatIds: ids }, tx);
    return { assigned: ids };
  });
}

/** Seats per tier: everything not blocked is on sale; sold and still-live holds can't be taken away. */
export type TierSeatCounts = { onSale: number; sold: number; held: number; free: number };

export async function tierSeatCounts(now: Date = new Date()): Promise<Record<string, TierSeatCounts>> {
  const { rows } = await db.execute<{ tier_id: string; on_sale: number; sold: number; held: number; free: number }>(sql`
    SELECT tier_id,
           count(*) FILTER (WHERE status <> 'blocked')::int AS on_sale,
           count(*) FILTER (WHERE status = 'sold')::int AS sold,
           count(*) FILTER (WHERE status = 'held' AND held_until > ${now})::int AS held,
           count(*) FILTER (WHERE status = 'available' OR (status = 'held' AND held_until <= ${now}))::int AS free
      FROM seats GROUP BY tier_id`);
  return Object.fromEntries(rows.map((r) => [r.tier_id, { onSale: r.on_sale, sold: r.sold, held: r.held, free: r.free }]));
}

export const MAX_TIER_SEATS = 5000;
export const TierCapacity = z.object({ id: z.uuid(), seats: z.number().int().min(0).max(MAX_TIER_SEATS) });

/** New seats a tier gets when there are no blocked ones left to reopen: rows of 20 behind the existing seats. */
const NEW_ROW = "X";
const PER_ROW = 20;
const GAP = 30;

/** Creates `count` brand-new available seats for the tier, in rows of 20 behind every existing seat. */
async function insertNewSeats(tx: Tx, tier: { id: string; name: string }, count: number): Promise<number> {
  const { rows: m } = await tx.execute<{ next: number; max_y: number }>(sql`
    SELECT (SELECT COALESCE(MAX(number), 0) FROM seats WHERE section = ${tier.name} AND row = ${NEW_ROW})::int AS next,
           (SELECT COALESCE(MAX(y), 0) FROM seats)::float8 AS max_y`);
  const first = Number(m[0].next) + 1;
  const baseY = Number(m[0].max_y) + GAP;
  const values = Array.from({ length: count }, (_, i) => {
    const number = first + i;
    return {
      label: `${tier.name}-${NEW_ROW}-${number}`,
      section: tier.name,
      row: NEW_ROW,
      number,
      x: GAP + GAP * (i % PER_ROW),
      y: baseY + GAP * Math.floor(i / PER_ROW),
      tierId: tier.id,
    };
  });
  for (let i = 0; i < values.length; i += 500) await tx.insert(seats).values(values.slice(i, i + 500));
  return count;
}

export const MAX_ADD_SEATS = 2000;
export const AddTierSeats = z.object({ tierId: z.uuid(), count: z.number().int().min(1).max(MAX_ADD_SEATS) });

/**
 * Adds `count` new seats to a tier and puts them on sale straight away (Admin > Seats > Add seats).
 * Always creates new seats; blocked seats stay blocked. Logged to the audit log.
 */
export async function addTierSeats(
  input: z.input<typeof AddTierSeats>, adminUserId: string,
): Promise<{ tierName: string; added: number; onSale: number }> {
  const { tierId, count } = AddTierSeats.parse(input);
  return db.transaction(async (tx) => {
    const [tier] = await tx.select({ id: tiers.id, name: tiers.name }).from(tiers).where(eq(tiers.id, tierId)).for("update");
    if (!tier) throw notFound();
    await insertNewSeats(tx, tier, count);
    const { rows } = await tx.execute<{ on_sale: number }>(sql`
      SELECT count(*)::int AS on_sale FROM seats WHERE tier_id = ${tierId} AND status <> 'blocked'`);
    const onSale = rows[0].on_sale;
    await logAudit(adminUserId, "add_seats", { tierId, tierName: tier.name, added: count, onSale }, tx);
    return { tierName: tier.name, added: count, onSale };
  });
}

/**
 * Sets how many seats of a tier are on sale (not blocked). Raising it first reopens this tier's
 * blocked, unbooked seats, then adds new seats (labelled `<Tier>-X-<n>`). Lowering it blocks free
 * seats, back rows first; sold or held seats are never taken away, so asking for fewer than that is
 * refused. All-or-nothing, and logged to the audit log.
 */
export async function setTierCapacity(
  input: z.input<typeof TierCapacity>, adminUserId: string,
): Promise<{ before: number; after: number; reopened: number; added: number; blocked: number }> {
  const { id, seats: target } = TierCapacity.parse(input);
  return db.transaction(async (tx) => {
    // Locking the tier row serialises capacity changes to the same tier.
    const [tier] = await tx.select({ id: tiers.id, name: tiers.name }).from(tiers).where(eq(tiers.id, id)).for("update");
    if (!tier) throw notFound();
    const { rows: c } = await tx.execute<{ on_sale: number }>(sql`
      SELECT count(*)::int AS on_sale FROM seats WHERE tier_id = ${id} AND status <> 'blocked'`);
    const before = c[0].on_sale;
    let reopened = 0, added = 0, blocked = 0;

    if (target > before) {
      let need = target - before;
      const { rows: reopen } = await tx.execute<{ id: string }>(sql`
        SELECT id FROM seats
         WHERE tier_id = ${id} AND status = 'blocked' AND booking_id IS NULL
         ORDER BY y, x, section, row, number
         LIMIT ${need}
         FOR UPDATE`);
      if (reopen.length) {
        await tx.execute(sql`
          UPDATE seats SET status = 'available', version = version + 1
           WHERE id = ANY(${sql.param(reopen.map((r) => r.id))}::uuid[])`);
      }
      reopened = reopen.length;
      need -= reopened;
      if (need > 0) added = await insertNewSeats(tx, tier, need);
    } else if (target < before) {
      const drop = before - target;
      const { rows: free } = await tx.execute<{ id: string }>(sql`
        SELECT id FROM seats
         WHERE tier_id = ${id} AND status = 'available'
         ORDER BY y DESC, x DESC, number DESC
         LIMIT ${drop}
         FOR UPDATE`);
      if (free.length < drop) {
        throw new AppError(
          "TIER_SEATS_TAKEN",
          `Only ${free.length} unsold seats can be removed from ${tier.name}; the lowest it can go right now is ${before - free.length}.`,
          409,
        );
      }
      await tx.execute(sql`
        UPDATE seats SET status = 'blocked', version = version + 1
         WHERE id = ANY(${sql.param(free.map((r) => r.id))}::uuid[])`);
      blocked = drop;
    }

    if (target !== before) {
      await logAudit(adminUserId, "set_tier_capacity", {
        tierId: id, tierName: tier.name, old: before, new: target, reopened, added, blocked,
      }, tx);
    }
    return { before, after: target, reopened, added, blocked };
  });
}

/**
 * Puts the venue on the two-pass plan: front seats Silver, the rest Regular (see src/server/seats/setupPasses.ts).
 *
 * Usage (dry run first, then --apply):
 *   npm run passes:setup -- --silver 100 --regular 600 --silver-price 500 --regular-price 300
 *   npm run passes:setup -- --silver 100 --regular 600 --silver-price 500 --regular-price 300 --apply
 *
 * Prices are in rupees. Uses DATABASE_URL from the environment or .env.local.
 */
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });

function arg(name: string): number {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  if (!Number.isInteger(v) || v < 0) {
    console.error(`Missing or bad --${name} (whole number)`);
    process.exit(1);
  }
  return v;
}

const input = {
  silverSeats: arg("silver"),
  regularSeats: arg("regular"),
  silverPricePaise: arg("silver-price") * 100,
  regularPricePaise: arg("regular-price") * 100,
};
const apply = process.argv.includes("--apply");

const { setupPasses } = await import("../src/server/seats/setupPasses");
const { closeDb } = await import("../src/db/client");
try {
  const r = await setupPasses(input, { apply });
  console.log(`${r.totalSeats} seats: ${r.silver} Silver, ${r.regular} Regular, ${r.blocked} extra blocked.`);
  if (r.removedTiers.length) console.log(`Tiers removed (no seats left): ${r.removedTiers.join(", ")}`);
  console.log(apply ? "Applied." : "Dry run only, nothing changed. Re-run with --apply to save.");
} finally {
  await closeDb();
}

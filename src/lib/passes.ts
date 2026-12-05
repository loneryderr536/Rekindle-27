/**
 * The two passes on sale for ONE·26. Prices and capacity live in the database (Admin > Tiers and the
 * seat map); this file only decides how each pass looks and what it promises. A tier is matched by
 * name, case-insensitively, so renaming "Silver" in Admin > Tiers also changes its look.
 */
export type PassStyle = "silver" | "regular";

export type PassLook = {
  style: PassStyle;
  /** Short label on tickets and the gate scanner, e.g. "SILVER PASS". */
  label: string;
  /** One-line benefit shown on the register page, the ticket and the gate scanner. */
  perk: string | null;
};

const LOOKS: Record<PassStyle, PassLook> = {
  silver: { style: "silver", label: "Silver pass", perk: "Front seating" },
  regular: { style: "regular", label: "Regular pass", perk: null },
};

export function passLook(tierName: string): PassLook {
  return /silver/i.test(tierName) ? LOOKS.silver : LOOKS.regular;
}

/** A tier the guest can pick on /register, as `/api/pricing` returns it. */
export type PassOption = { tierId: string; name: string; pricePaise: number; available: number };

/** How many of each pass the guest wants; zero-count rows are dropped before saving. */
export type PassPick = { tierId: string; count: number };

/** "2 × Silver, 1 × Regular" (empty picks skipped). */
export function describePicks(picks: { name: string; count: number }[]): string {
  return picks.filter((p) => p.count > 0).map((p) => `${p.count} × ${p.name}`).join(", ");
}

/** Premium first: the order passes are shown in on the register page. */
export function sortPassOptions<T extends { pricePaise: number; name: string }>(tiers: T[]): T[] {
  return [...tiers].sort((a, b) => b.pricePaise - a.pricePaise || a.name.localeCompare(b.name));
}

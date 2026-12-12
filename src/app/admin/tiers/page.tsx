import type { Metadata } from "next";
import { TiersAdmin } from "@/components/TiersAdmin";
import { tierSeatCounts } from "@/server/admin/tiers";
import { requireAdminPage } from "@/server/auth/guard";
import { listSeats } from "@/server/seats/listSeats";

export const metadata: Metadata = { title: "Tiers", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminTiersPage() {
  await requireAdminPage(["admin"]);
  const [{ tiers }, counts] = await Promise.all([listSeats(), tierSeatCounts()]);
  return (
    <main className="o26-admin-page space-y-6">
      <h1 className="font-display text-4xl font-bold text-plum">Tiers, prices &amp; seats</h1>
      <TiersAdmin tiers={tiers} counts={counts} />
    </main>
  );
}

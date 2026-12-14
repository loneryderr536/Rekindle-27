import type { Metadata } from "next";
import Link from "next/link";
import { BookingsTable } from "@/components/BookingsTable";
import { searchBookings } from "@/server/admin/bookings";
import { requireAdminPage } from "@/server/auth/guard";

export const metadata: Metadata = { title: "Bookings", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminBookings({ searchParams }: PageProps<"/admin/bookings">) {
  await requireAdminPage(["admin"]);
  const sp = await searchParams;
  const raw = sp.q;
  const q = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? "";
  const found = q.length >= 2 ? await searchBookings(q) : [];
  // A guest who tried several times shows up once: their earlier unpaid attempts are a click away.
  const showAll = sp.all === "1";
  const older = found.filter((b) => b.olderAttempt).length;
  const rows = showAll ? found : found.filter((b) => !b.olderAttempt);
  return (
    <main className="o26-admin-page space-y-6">
      <h1 className="font-display text-4xl font-bold text-plum">Bookings</h1>
      <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="field sm:flex-1">
          <span>Find a booking</span>
          <input name="q" defaultValue={q} placeholder="Code, email, phone or name" maxLength={100} />
        </label>
        <button type="submit" className="btn-primary w-full sm:w-auto">Search</button>
      </form>
      {q.length === 0 ? null : q.length < 2 ? (
        <p className="text-muted">Type at least 2 characters.</p>
      ) : (
        <>
          <BookingsTable rows={rows} empty={`No bookings match "${q}".`} />
          {older > 0 && (
            <Link href={`/admin/bookings?q=${encodeURIComponent(q)}${showAll ? "" : "&all=1"}`} className="text-sm font-semibold underline">
              {showAll ? "Hide" : "Show"} {older} older unpaid {older === 1 ? "attempt" : "attempts"}
            </Link>
          )}
        </>
      )}
    </main>
  );
}

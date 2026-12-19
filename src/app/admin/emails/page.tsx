import type { Metadata } from "next";
import Link from "next/link";
import { RetryEmailButton } from "@/components/RetryEmailButton";
import { formatIst } from "@/lib/istTime";
import { listEmailProblems } from "@/server/admin/emails";
import { requireAdminPage } from "@/server/auth/guard";

export const metadata: Metadata = { title: "Emails", robots: { index: false } };
export const dynamic = "force-dynamic";

const KIND: Record<string, string> = {
  tickets: "Tickets",
  payment_rejected: "Payment not found",
  cancellation: "Booking cancelled",
  refund_notice: "Refund notice",
  admin_payment_review: "Payment to verify (to staff)",
};

export default async function AdminEmailsPage() {
  await requireAdminPage(["admin"]);
  const rows = await listEmailProblems();
  return (
    <main className="o26-admin-page space-y-6">
      <header className="space-y-2">
        <h1 className="font-display text-4xl font-bold text-plum">Emails</h1>
        <p className="text-muted">Emails that did not go out. The site keeps trying for about two days before it gives up.</p>
      </header>
      {rows.length === 0 ? (
        <p className="text-muted">No email problems in the last 7 days.</p>
      ) : (
        <div className="overflow-x-auto o26-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="p-3">Booking</th><th className="p-3">Guest</th><th className="p-3">Email</th>
                <th className="p-3">State</th><th className="p-3">Error</th><th className="p-3"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line align-top last:border-0">
                  <td className="p-3">
                    <Link href={`/admin/bookings/${r.bookingId}`} className="font-mono font-semibold underline">{r.publicCode}</Link>
                  </td>
                  <td className="p-3">{r.guestName}</td>
                  <td className="p-3">{KIND[r.kind] ?? r.kind}</td>
                  <td className={`p-3 ${r.status === "failed" ? "font-semibold text-danger" : ""}`}>
                    {r.status === "failed" ? "Failed" : `Trying again at ${formatIst(r.nextAttemptAt)}`}
                  </td>
                  <td className="max-w-xs break-words p-3 text-xs">{r.error}</td>
                  <td className="p-3"><RetryEmailButton id={r.id} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

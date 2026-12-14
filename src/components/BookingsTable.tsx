import Link from "next/link";
import { DeleteBookingButton } from "@/components/DeleteBookingButton";
import { formatIst } from "@/lib/istTime";
import { formatInr } from "@/lib/money";
import type { BookingSummary } from "@/server/admin/dashboard";

export function BookingsTable({ rows, empty }: { rows: (BookingSummary & { deletable?: boolean })[]; empty: string }) {
  if (rows.length === 0) return <p className="text-muted">{empty}</p>;
  const anyDeletable = rows.some((r) => r.deletable);
  return (
    <div className="overflow-x-auto o26-card">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-muted">
          <tr>
            <th className="p-3">Code</th>
            <th className="p-3">Name</th>
            <th className="p-3">Status</th>
            <th className="p-3 text-right">Seats</th>
            <th className="p-3 text-right">Amount</th>
            <th className="p-3">Created</th>
            {anyDeletable && <th className="p-3"><span className="sr-only">Delete</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-line last:border-0">
              <td className="p-3 font-mono font-semibold">
                <Link href={`/admin/bookings/${r.id}`} className="underline">{r.publicCode}</Link>
              </td>
              <td className="p-3">{r.name}</td>
              <td className="p-3">{r.status}</td>
              <td className="p-3 text-right tabular-nums">{r.seatCount}</td>
              <td className="p-3 text-right tabular-nums">{formatInr(r.amountPaise)}</td>
              <td className="p-3 whitespace-nowrap">{formatIst(r.createdAt)}</td>
              {anyDeletable && (
                <td className="p-3">
                  {r.deletable && <DeleteBookingButton bookingId={r.id} publicCode={r.publicCode} name={r.name} />}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

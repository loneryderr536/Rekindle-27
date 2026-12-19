import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { PaymentDecision } from "@/components/PaymentDecision";
import { formatInr } from "@/lib/money";
import { UPI_PAYEE, VERIFY_WITHIN_HOURS } from "@/lib/upi";
import { requireAdminPage } from "@/server/auth/guard";
import { listPaymentQueue, listRecentDecisions } from "@/server/payments/upiManual";

export const metadata: Metadata = { title: "Payment verification", robots: { index: false } };
export const dynamic = "force-dynamic";

const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

function age(from: Date | null, now: number): { text: string; overdue: boolean } {
  if (!from) return { text: "—", overdue: false };
  const mins = Math.max(0, Math.floor((now - from.getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  return { text: h > 0 ? `${h}h ${mins % 60}m ago` : `${mins}m ago`, overdue: h >= VERIFY_WITHIN_HOURS };
}

export default async function PaymentsPage() {
  await requireAdminPage(["admin"], "/admin/login?next=payments");
  const [queue, recent] = await Promise.all([listPaymentQueue(), listRecentDecisions()]);
  // eslint-disable-next-line react-hooks/purity -- server component, rendered per request
  const now = Date.now();
  const overdue = queue.filter((q) => age(q.submittedAt, now).overdue).length;

  return (
    <main className="o26-admin-page space-y-8">
      <AutoRefresh ms={60_000} />
      <header className="space-y-2">
        <h1 className="font-display text-4xl font-bold text-plum">Payment verification</h1>
        <p className="text-sm text-muted">
          Guests paid {UPI_PAYEE.name} ({UPI_PAYEE.vpa}) by UPI and typed in their UTR. Open the bank statement,
          find each UTR, check the amount, then mark it received or not received. Oldest first.
        </p>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="o26-card p-4">
          <p className="text-sm text-muted">Waiting</p>
          <p className="font-display text-3xl font-bold">{queue.length}</p>
        </div>
        <div className={`o26-card p-4 ${overdue ? "ring-2 ring-danger" : ""}`}>
          <p className="text-sm text-muted">Over {VERIFY_WITHIN_HOURS} h</p>
          <p className={`font-display text-3xl font-bold ${overdue ? "text-danger" : ""}`}>{overdue}</p>
        </div>
        <div className="o26-card p-4">
          <p className="text-sm text-muted">Amount waiting</p>
          <p className="font-display text-3xl font-bold">{formatInr(queue.reduce((s, q) => s + q.amountPaise, 0))}</p>
        </div>
      </section>

      <section aria-labelledby="queue-h" className="space-y-3">
        <h2 id="queue-h" className="font-display text-2xl font-bold">To verify</h2>
        {queue.length === 0 ? (
          <p className="o26-card p-6 text-muted">Nothing to verify. New submissions appear here automatically.</p>
        ) : (
          <ul className="space-y-3">
            {queue.map((q) => {
              const a = age(q.submittedAt, now);
              return (
                <li key={q.id} className={`o26-card grid gap-4 p-5 md:grid-cols-[1fr_auto] ${a.overdue ? "ring-2 ring-danger" : ""}`}>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-3">
                      <Link href={`/admin/bookings/${q.id}`} className="font-display text-xl font-bold underline">{q.publicCode}</Link>
                      <span className="font-display text-xl font-bold tabular-nums">{formatInr(q.amountPaise)}</span>
                      <span className={`text-sm ${a.overdue ? "font-semibold text-danger" : "text-muted"}`}>{a.text}</span>
                    </div>
                    <p className="m-0 text-lg">
                      UTR <span className="select-all font-mono font-semibold tracking-wider">{q.upiRef}</span>
                    </p>
                    <p className="m-0 text-sm">
                      {q.name} · <a className="underline" href={`tel:${q.phone}`}>{q.phone}</a> · {q.email}
                    </p>
                    <p className="m-0 text-sm text-muted">
                      {q.passes || `${q.seatCount} ${q.seatCount === 1 ? "ticket" : "tickets"}`}
                      {q.submittedAt && <> · submitted {dateTime.format(q.submittedAt)}</>}
                    </p>
                    {q.seatsHeld < q.seatCount && (
                      <p className="m-0 text-sm font-semibold text-danger">
                        Paid after the hold ran out: only {q.seatsHeld} of {q.seatCount} seats are held. Approving will
                        take free seats if there are any.
                      </p>
                    )}
                  </div>
                  <div className="md:w-72">
                    <PaymentDecision bookingId={q.id} publicCode={q.publicCode} amount={formatInr(q.amountPaise)} utr={q.upiRef ?? ""} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="recent-h" className="space-y-3">
        <h2 id="recent-h" className="font-display text-2xl font-bold">Recent decisions</h2>
        <div className="o26-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="p-3">Booking</th>
                <th className="p-3">UTR</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Result</th>
                <th className="p-3">By</th>
                <th className="p-3">When</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 && (
                <tr><td colSpan={6} className="p-3 text-muted">No decisions yet.</td></tr>
              )}
              {recent.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 align-top">
                  <td className="p-3"><Link href={`/admin/bookings/${r.id}`} className="font-semibold underline">{r.publicCode}</Link><br /><span className="text-muted">{r.name}</span></td>
                  <td className="p-3 font-mono">{r.upiRef ?? "—"}</td>
                  <td className="p-3 text-right tabular-nums">{formatInr(r.amountPaise)}</td>
                  <td className="p-3">
                    {r.status === "paid"
                      ? <span className="font-semibold">Received</span>
                      : <><span className="font-semibold text-danger">Not received</span>{r.rejectionReason && <><br /><span className="text-muted">{r.rejectionReason}</span></>}</>}
                  </td>
                  <td className="p-3 text-muted">{r.verifiedBy ?? "—"}</td>
                  <td className="p-3 text-muted">{r.verifiedAt ? dateTime.format(r.verifiedAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

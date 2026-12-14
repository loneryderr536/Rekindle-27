import type { Metadata } from "next";
import Link from "next/link";
import { BookingsTable } from "@/components/BookingsTable";
import { formatInr } from "@/lib/money";
import { getDashboard } from "@/server/admin/dashboard";
import { listEmailProblems } from "@/server/admin/emails";
import { formatIst } from "@/lib/istTime";
import { requireAdminPage } from "@/server/auth/guard";
import { staleJobs } from "@/server/jobs/health";
import { countPaymentQueue } from "@/server/payments/upiManual";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };
export const dynamic = "force-dynamic";

const JOB_LABEL = { cleanup: "Expired bookings", outbox: "Emails", backup: "Booking backup" };

const TOOLS = [
  { href: "/admin/payments", label: "Payments", desc: "Verify UPI payments against the bank, issue tickets." },
  { href: "/admin/checkins", label: "Check-ins", desc: "Live check-in progress across every gate." },
  { href: "/admin/bookings", label: "Bookings", desc: "Search by code, email, phone or name." },
  { href: "/admin/emails", label: "Emails", desc: "Emails that did not go out, and a button to try again." },
  { href: "/admin/seats", label: "Seats", desc: "Block seats, issue comps, or sell for cash." },
  { href: "/admin/seat-designer", label: "Seat designer", desc: "Lay out the venue visually." },
  { href: "/admin/tiers", label: "Tiers", desc: "Prices, colours and number of seats per tier." },
  { href: "/admin/audit", label: "Audit log", desc: "Every admin action, who and when." },
  { href: "/scan", label: "Gate scanner", desc: "Scan or manually check in a ticket." },
];

export default async function AdminHome() {
  await requireAdminPage(["admin"]);
  const [d, waiting, emails, stale] = await Promise.all([getDashboard(), countPaymentQueue(), listEmailProblems(), staleJobs()]);
  const failedEmails = emails.filter((e) => e.status === "failed").length;
  return (
    <main className="o26-admin-page space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl font-bold text-plum">Dashboard</h1>
        {/* Plain link: the response is a file download, not a page. */}
        <a href="/api/admin/export" className="btn-ghost" download>
          Export CSV
        </a>
      </header>

      {waiting > 0 && (
        <Link href="/admin/payments" className="o26-card flex items-center justify-between gap-4 p-6 ring-2 ring-marigold">
          <span>
            <span className="font-display text-xl font-bold">{waiting} UPI {waiting === 1 ? "payment" : "payments"} waiting for verification</span>
            <span className="block text-sm text-muted">Guests are waiting for their tickets. Check the bank statement and approve.</span>
          </span>
          <span className="btn-primary shrink-0">Verify now</span>
        </Link>
      )}

      {stale.length > 0 && (
        <div role="status" className="o26-card p-6 ring-2 ring-danger">
          <p className="font-display m-0 text-xl font-bold">Background jobs are not running</p>
          <p className="mb-0 mt-1 text-sm text-muted">
            Emails, expired bookings or the booking backup may be delayed. Last run:{" "}
            {stale.map((j) => `${JOB_LABEL[j.name]}: ${j.lastOkAt ? formatIst(j.lastOkAt) : "never"}`).join(" · ")}
          </p>
        </div>
      )}

      {failedEmails > 0 && (
        <Link href="/admin/emails" className="o26-card flex items-center justify-between gap-4 p-6 ring-2 ring-danger">
          <span>
            <span className="font-display text-xl font-bold">{failedEmails} {failedEmails === 1 ? "email" : "emails"} could not be sent</span>
            <span className="block text-sm text-muted">See why, and try again.</span>
          </span>
          <span className="btn-primary shrink-0">View emails</span>
        </Link>
      )}

      <section aria-labelledby="tools-h" className="space-y-3">
        <h2 id="tools-h" className="font-display text-2xl font-bold">Tools</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {TOOLS.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className="o26-card block p-6 transition-transform hover:-translate-y-0.5"
            >
              <p className="font-display text-xl font-bold text-plum">{t.label}</p>
              <p className="mt-2 text-[15px] leading-snug text-muted">{t.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      <section aria-label="Revenue" className="o26-navy rounded-xl p-7 text-white">
        <p className="text-base text-white/70">Revenue (paid bookings)</p>
        <p className="font-display text-5xl font-bold text-marigold">{formatInr(d.revenuePaise)}</p>
      </section>

      <section aria-labelledby="tiers-h" className="space-y-3">
        <h2 id="tiers-h" className="font-display text-2xl font-bold">Seats by tier</h2>
        <div className="overflow-x-auto o26-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="p-3">Tier</th>
                <th className="p-3 text-right">Available</th>
                <th className="p-3 text-right">Held</th>
                <th className="p-3 text-right">Sold</th>
                <th className="p-3 text-right">Comp</th>
                <th className="p-3 text-right">Blocked</th>
              </tr>
            </thead>
            <tbody>
              {d.tiers.map((t) => (
                <tr key={t.name} className="border-b border-line last:border-0">
                  <th scope="row" className="p-3 font-semibold">{t.name}</th>
                  <td className="p-3 text-right tabular-nums">{t.available}</td>
                  <td className="p-3 text-right tabular-nums">{t.held}</td>
                  <td className="p-3 text-right tabular-nums">{t.sold}</td>
                  <td className="p-3 text-right tabular-nums">{t.comp}</td>
                  <td className="p-3 text-right tabular-nums">{t.blocked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="discounts-h" className="space-y-3">
        <h2 id="discounts-h" className="font-display text-2xl font-bold">Discount codes</h2>
        <div className="overflow-x-auto o26-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="p-3">Code</th>
                <th className="p-3 text-right">Discount</th>
                <th className="p-3 text-right">Used</th>
                <th className="p-3 text-right">Left</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {d.discounts.map((c) => (
                <tr key={c.code} className="border-b border-line last:border-0">
                  <th scope="row" className="p-3 font-semibold">{c.code}</th>
                  <td className="p-3 text-right tabular-nums">{c.percent}%</td>
                  <td className="p-3 text-right tabular-nums">
                    {c.used}{c.maxUses !== null ? ` / ${c.maxUses}` : ""}
                  </td>
                  <td className="p-3 text-right tabular-nums">
                    {c.maxUses !== null ? Math.max(c.maxUses - c.used, 0) : "No limit"}
                  </td>
                  <td className="p-3">{c.active ? "Active" : "Off"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="recent-h" className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 id="recent-h" className="font-display text-2xl font-bold">Recent bookings</h2>
          <Link href="/admin/bookings" className="text-sm font-semibold underline">Search bookings</Link>
        </div>
        <BookingsTable rows={d.recent} empty="No bookings yet." />
      </section>
    </main>
  );
}

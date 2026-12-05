"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const QUICK_REASONS = [
  "No payment with this UTR in our bank statement",
  "Amount received does not match the booking total",
  "UTR belongs to a different payment",
];

/** Approve / reject buttons for one booking in the manual UPI verification queue. */
export function PaymentDecision(
  { bookingId, publicCode, amount, utr }: { bookingId: string; publicCode: string; amount: string; utr: string },
) {
  const router = useRouter();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(QUICK_REASONS[0]);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(kind: "approve" | "reject") {
    setBusy(kind);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/payments/${bookingId}/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: kind === "reject" ? JSON.stringify({ reason }) : "{}",
      });
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setNote({ ok: false, text: body?.error?.message ?? "Something went wrong." });
        return;
      }
      setNote({ ok: true, text: kind === "approve" ? "Approved. Tickets emailed." : "Rejected. Guest notified." });
      router.refresh();
    } catch {
      setNote({ ok: false, text: "Network problem. Please try again." });
    } finally {
      setBusy(null);
    }
  }

  function approve() {
    if (!window.confirm(`Confirm ${amount} with UTR ${utr} is in the bank for ${publicCode}?\n\nThis issues the tickets and emails them.`)) return;
    void send("approve");
  }

  return (
    <div className="space-y-2">
      {!rejecting ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy !== null} onClick={approve}>
            {busy === "approve" ? "Approving…" : "✓ Received"}
          </button>
          <button type="button" className="btn-ghost text-danger" disabled={busy !== null} onClick={() => setRejecting(true)}>
            ✕ Not received
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm">
            <span className="font-semibold">Reason shown to the guest</span>
            <select className="mt-1 w-full rounded-lg border border-line bg-white p-2" value={QUICK_REASONS.includes(reason) ? reason : ""}
              onChange={(e) => setReason(e.target.value)}>
              {QUICK_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
              <option value="">Other (type below)</option>
            </select>
          </label>
          <textarea className="w-full rounded-lg border border-line bg-white p-2 text-sm" rows={2} maxLength={500}
            value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost text-danger" disabled={busy !== null || reason.trim().length < 3}
              onClick={() => void send("reject")}>
              {busy === "reject" ? "Rejecting…" : "Reject & notify guest"}
            </button>
            <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => setRejecting(false)}>Back</button>
          </div>
        </div>
      )}
      {note && <p role="status" className={note.ok ? "text-sm text-muted" : "text-sm text-danger"}>{note.text}</p>}
    </div>
  );
}

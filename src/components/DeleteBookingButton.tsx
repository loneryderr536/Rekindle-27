"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Deletes an unpaid booking after asking. `backTo` leaves the page (the booking's own page is gone). */
export function DeleteBookingButton(
  { bookingId, publicCode, name, backTo }: { bookingId: string; publicCode: string; name: string; backTo?: string },
) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!window.confirm(
      `Delete unpaid booking ${publicCode} (${name})?\n\nFirst check that no payment for it has reached the bank. This cannot be undone.`,
    )) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}`, { method: "DELETE" });
      // 404: another admin already deleted it, which is what was asked for.
      if (res.ok || res.status === 404) {
        // Not both: this page's booking is gone, so refreshing it would only load a 404.
        if (backTo) router.push(backTo);
        else router.refresh();
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(body?.error?.message ?? "Could not delete the booking.");
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className="font-semibold text-danger underline" disabled={busy}
        aria-label={`Delete booking ${publicCode}`} onClick={() => void remove()}>
        {busy ? "Deleting…" : "Delete"}
      </button>
      {error && <p role="alert" className="m-0 mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}

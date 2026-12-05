"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

/**
 * Booking code + the mobile number (or email) used to book → the guest's booking page
 * (via POST /api/booking/lookup). Needs no email delivery, so it always works.
 */
export function FindBookingForm({ submitLabel = "Find my tickets" }: { submitLabel?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/booking/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ publicCode: form.get("publicCode"), contact: form.get("contact") }),
      });
      if (res.ok) {
        const { accessToken } = (await res.json()) as { accessToken: string };
        router.push(`/booking/${encodeURIComponent(accessToken)}`);
        return;
      }
      setError(
        res.status === 429
          ? "Too many attempts. Please wait a few minutes and try again."
          : res.status === 404
            ? "No booking matches that code and mobile number. Check both and try again."
            : "Something went wrong. Please try again.",
      );
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <label className="field">
        <span>Booking code</span>
        <input name="publicCode" required maxLength={64} autoComplete="off" autoCapitalize="characters"
          spellCheck={false} placeholder="e.g. K7MQ2X" className="font-mono uppercase" />
        <small>Six letters and numbers, shown at the top of your booking page (e.g. Booking N2CF7G).</small>
      </label>
      <label className="field">
        <span>Mobile number</span>
        <input name="contact" type="text" required autoComplete="tel" inputMode="tel" placeholder="98765 43210" maxLength={320} />
        <small>The number you booked with. Your email works here too.</small>
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" className="btn-primary w-full" disabled={busy}>
        {busy ? "Looking up…" : submitLabel}
      </button>
    </form>
  );
}

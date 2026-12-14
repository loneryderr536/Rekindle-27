"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function RetryEmailButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/emails/${id}/retry`, { method: "POST" });
      if (res.ok) router.refresh();
      else {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? "Could not try again.");
      }
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" className="btn-ghost whitespace-nowrap" disabled={busy} onClick={retry}>
        {busy ? "Sending..." : "Try again"}
      </button>
      {error && <p role="status" className="text-sm text-danger">{error}</p>}
    </div>
  );
}

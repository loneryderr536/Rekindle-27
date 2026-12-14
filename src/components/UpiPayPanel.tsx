"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { clearHoldToken } from "@/lib/activeHold";
import { formatCountdown } from "@/lib/countdown";
import { formatInr } from "@/lib/money";
import {
  isValidUtr, normalizeUtr, UPI_APP_ORDER, UPI_PAYEE, upiAppLabel, upiAppLink, upiPayLink, VERIFY_WITHIN_HOURS,
} from "@/lib/upi";

const noopSubscribe = () => () => {};
/** iPhones/iPads need each app's own URL scheme; everything else gets Android intents. */
const readPlatform = (): "android" | "ios" =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    ? "ios"
    : "android";

const offsets = new Map<string, number>();

/**
 * Server clock minus this phone's clock, measured when the page data first arrived. Remembered, because
 * going Back shows the same saved data again, and measuring then would restart the countdown.
 */
function clockOffsetFor(serverNow: string | undefined): number {
  if (!serverNow) return 0;
  const offset = offsets.get(serverNow) ?? new Date(serverNow).getTime() - Date.now();
  if (typeof window !== "undefined") offsets.set(serverNow, offset);
  return offset;
}

type Props = {
  accessToken: string;
  publicCode: string;
  amountPaise: number;
  /** ISO time the seat hold ends; null when it already has (the guest may still have paid). */
  holdExpiresAt: string | null;
  /** Server time when the page was made, so a phone with a wrong clock does not end the hold early. */
  serverNow?: string;
  /** QR (data URL) of the bank's business QR with the total filled in. */
  qrDataUrl: string;
  /** The bank's QR exactly as issued, with no amount: the fallback if an app refuses the one above. */
  bankQrDataUrl: string;
};

/**
 * Manual UPI checkout on the booking page: pay the organiser's account by UPI, then type the
 * 12-digit UTR so an admin can match it against the bank statement.
 */
export function UpiPayPanel({ accessToken, publicCode, amountPaise, holdExpiresAt, serverNow, qrDataUrl, bankQrDataUrl }: Props) {
  const router = useRouter();
  const platform = useSyncExternalStore(noopSubscribe, readPlatform, () => "android" as const);
  const [now, setNow] = useState(() => Date.now());
  const [clockOffset] = useState(() => clockOffsetFor(serverNow));
  /** The QR and the phone buttons carry the total, until the guest says their app refused it. */
  const [fillAmount, setFillAmount] = useState(true);
  const [copied, setCopied] = useState(false);
  const [utr, setUtr] = useState("");
  const [paidChecked, setPaidChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!holdExpiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [holdExpiresAt]);
  const remaining = holdExpiresAt ? new Date(holdExpiresAt).getTime() - (now + clockOffset) : 0;
  const expired = remaining <= 0;
  // The hold ended while the page was open: reload the server's part, which still says the seats are held.
  const endedHere = expired && holdExpiresAt !== null;
  useEffect(() => {
    if (endedHere) router.refresh();
  }, [endedHere, router]);

  const phoneLink = upiPayLink({ amountPaise: fillAmount ? amountPaise : null, publicCode });

  async function copyVpa() {
    try {
      await navigator.clipboard.writeText(UPI_PAYEE.vpa);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the ID is on screen to copy by hand.
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidUtr(utr)) {
      setError("The UTR is the 12-digit number in your UPI app's payment details (e.g. 412345678901).");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/payments/upi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken, utr: normalizeUtr(utr) }),
      });
      const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      if (!res.ok && body?.error?.code !== "ALREADY_SUBMITTED") {
        setError(body?.error?.message ?? "Couldn't submit. Please try again.");
        return;
      }
      clearHoldToken();
      router.refresh();
    } catch {
      setError("Couldn't reach the box office. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function release() {
    if (!window.confirm("Release your seats? Only do this if you have NOT paid.")) return;
    setReleasing(true);
    try {
      await fetch("/api/holds/current", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken }),
      });
      clearHoldToken();
      router.push("/register");
    } finally {
      setReleasing(false);
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2 lg:items-start">
      {/* Step 1: pay. On desktop the two steps sit side by side. */}
      {expired ? (
        <div className="o26-card p-6 lg:p-8" role="status">
          <h2 className="font-display m-0 text-xl font-semibold">Your seat hold has ended</h2>
          <p className="mb-0 mt-3">
            <strong>Please don&apos;t pay now.</strong> Already paid? Enter your UTR here and we&apos;ll verify it.
          </p>
          <p className="mb-0 mt-3">
            Not paid yet? <Link href="/register" className="underline">Start a new booking</Link>
          </p>
        </div>
      ) : (
      <div className="o26-card p-6 lg:p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display m-0 text-xl font-semibold">1 · Pay by UPI</h2>
          {holdExpiresAt && (
            <span className="text-sm text-muted">
              Seats held for <span className="font-semibold tabular-nums text-flame">{formatCountdown(remaining)}</span>
            </span>
          )}
        </div>

        <p className="mt-3 text-sm text-muted">
          <span className="sm:hidden">Tap your UPI app below to pay.</span>
          <span className="hidden sm:inline">Scan with GPay, PhonePe, Paytm or any UPI app.</span>
        </p>

        <div className="mt-4 flex flex-col items-center gap-3">
          <div className="rounded-2xl bg-white p-3 shadow-[0_10px_30px_rgba(11,16,32,0.12)] ring-1 ring-line">
            {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated on the server */}
            <img src={fillAmount ? qrDataUrl : bankQrDataUrl} alt={`UPI QR code to pay ${formatInr(amountPaise)}`} width={232} height={232} className="block" />
          </div>
          <p className="font-display m-0 text-3xl font-semibold tabular-nums">{formatInr(amountPaise)}</p>
          <p className="m-0 text-center text-sm">
            {fillAmount
              ? <>{formatInr(amountPaise)} is filled in for you. Check it before you pay.</>
              : <strong className="text-danger">Enter exactly {formatInr(amountPaise)} in your UPI app.</strong>}
          </p>
          <p className="m-0 text-center text-sm">
            Paying <strong>{UPI_PAYEE.name}</strong>
            <br />
            <span className="text-muted">{UPI_PAYEE.bank}</span>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
            <code className="rounded-lg bg-sand px-2 py-1 ring-1 ring-line">{UPI_PAYEE.vpa}</code>
            <button type="button" className="underline" onClick={() => void copyVpa()}>{copied ? "Copied" : "Copy UPI ID"}</button>
          </div>
          {/* On a phone the QR can't scan itself: one button per app, because a plain upi:// link opens
              whatever the phone's default UPI handler is (often WhatsApp). */}
          <div className="w-full sm:hidden">
            <p className="m-0 mb-2 text-center text-sm font-semibold">Pay on this phone with</p>
            <div className="grid grid-cols-3 gap-2">
              {UPI_APP_ORDER.map((app) => (
                <a key={app} href={upiAppLink(app, phoneLink, platform)} className="btn-primary !px-2 text-center text-sm">
                  {upiAppLabel(app)}
                </a>
              ))}
            </div>
            <a href={phoneLink} className="mt-2 block text-center text-sm underline">Other UPI app</a>
          </div>
          <p className="m-0 text-center text-xs text-muted">
            Please add <strong>{publicCode}</strong> in the payment note if your app lets you.
          </p>
          <button type="button" className="text-sm underline" onClick={() => setFillAmount((v) => !v)}>
            {fillAmount ? "App shows an error? Pay without the amount filled in" : "Fill in the amount for me"}
          </button>
        </div>
      </div>
      )}

      {/* Step 2: tell us the UTR */}
      <form onSubmit={submit} className="o26-card space-y-4 p-6 lg:sticky lg:top-28 lg:p-8">
        <h2 className="font-display m-0 text-xl font-semibold">2 · Tell us you&apos;ve paid</h2>
        <p className="m-0 text-sm text-muted">
          After paying, open the payment in your UPI app and find the <strong>12-digit UTR / UPI reference number</strong>.
          We check every payment against our bank statement by hand.
        </p>
        <label className="block">
          <span className="text-sm font-semibold">UTR / UPI reference number</span>
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={16}
            placeholder="e.g. 412345678901"
            value={utr}
            onChange={(e) => setUtr(e.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3 text-lg tracking-widest tabular-nums"
            required
          />
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" checked={paidChecked} onChange={(e) => setPaidChecked(e.target.checked)} />
          <span>I have paid {formatInr(amountPaise)} to {UPI_PAYEE.name}.</span>
        </label>
        {error && <p role="alert" className="m-0 text-sm font-medium text-danger">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={busy || !paidChecked || !utr.trim()}>
          {busy ? "Submitting…" : "Submit for verification"}
        </button>
        <p className="m-0 text-xs text-muted">
          Your tickets unlock here once our team confirms the money reached the bank, usually within {VERIFY_WITHIN_HOURS} hours.
          {expired && " Your seat hold has run out, but if you already paid, submit the UTR anyway and we'll do our best to keep seats for you."}
        </p>
      </form>

      {!expired && (
        <div className="text-center lg:col-span-2">
          <button type="button" className="text-sm text-muted underline" disabled={releasing} onClick={() => void release()}>
            {releasing ? "Releasing…" : "I haven't paid — release my seats"}
          </button>
        </div>
      )}
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { attendeeStore, parseAttendee, saveAttendee, type Attendee } from "@/lib/attendee";
import { MAX_SEATS_PER_BOOKING } from "@/lib/constants";
import { formatInr } from "@/lib/money";
import { passLook, type PassOption } from "@/lib/passes";
import { normalizeIndianPhone } from "@/lib/phone";

/** Show "Only N left" once a pass is this close to selling out. */
const FEW_LEFT = 20;

/**
 * Step 1 of registration: name, email, phone and how many of each pass. No sign-in required.
 * `passes` is empty when the box office couldn't be reached; then it falls back to a plain head count.
 */
export function AttendeeForm({ passes = [] }: { passes?: PassOption[] }) {
  const raw = useSyncExternalStore<string | null | undefined>(
    attendeeStore.subscribe,
    attendeeStore.getSnapshot,
    attendeeStore.getServerSnapshot,
  );
  const stored = parseAttendee(raw);
  // Remount once the stored details are read, so "Edit details" comes back with the form filled in.
  return <DetailsForm key={raw ?? "new"} initial={stored} passes={passes} />;
}

/** Starting counts: what was saved before, else one of the cheapest pass that still has seats. */
function initialCounts(initial: Attendee | null, passes: PassOption[]): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(passes.map((p) => [p.tierId, 0]));
  const saved = initial?.passes?.filter((p) => p.tierId in counts);
  if (saved?.length) {
    for (const p of saved) counts[p.tierId] = Math.min(p.count, passes.find((o) => o.tierId === p.tierId)!.available);
    return counts;
  }
  const cheapest = [...passes].reverse().find((p) => p.available > 0);
  if (cheapest) counts[cheapest.tierId] = Math.min(initial?.participants ?? 1, cheapest.available);
  return counts;
}

function DetailsForm({ initial, passes }: { initial: Attendee | null; passes: PassOption[] }) {
  const router = useRouter();
  const [counts, setCounts] = useState(() => initialCounts(initial, passes));
  const [plain, setPlain] = useState(initial?.participants ?? 1);
  const withPasses = passes.length > 0;
  const participants = withPasses ? Object.values(counts).reduce((n, c) => n + c, 0) : plain;
  const totalPaise = passes.reduce((sum, p) => sum + p.pricePaise * (counts[p.tierId] ?? 0), 0);
  const [phoneError, setPhoneError] = useState(false);
  const [busy, setBusy] = useState(false);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const phone = String(data.get("phone") ?? "").trim();
    if (normalizeIndianPhone(phone) === null) {
      setPhoneError(true);
      e.currentTarget.querySelector<HTMLInputElement>('input[name="phone"]')?.focus();
      return;
    }
    setBusy(true);
    saveAttendee({
      name: String(data.get("name") ?? "").trim(),
      email: String(data.get("email") ?? "").trim(),
      phone,
      participants,
      ...(withPasses
        ? { passes: passes.filter((p) => counts[p.tierId] > 0).map((p) => ({ tierId: p.tierId, count: counts[p.tierId] })) }
        : {}),
    });
    router.push("/register/seats");
  }

  const step = (by: number) => setPlain((n) => Math.min(MAX_SEATS_PER_BOOKING, Math.max(1, n + by)));
  const stepPass = (p: PassOption, by: number) =>
    setCounts((c) => {
      const next = (c[p.tierId] ?? 0) + by;
      if (next < 0 || next > p.available) return c;
      if (by > 0 && participants >= MAX_SEATS_PER_BOOKING) return c;
      return { ...c, [p.tierId]: next };
    });

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <label className="field">
        <span>Full name</span>
        <input name="name" required minLength={2} maxLength={80} autoComplete="name" defaultValue={initial?.name ?? ""} />
      </label>
      <label className="field">
        <span>Email</span>
        <input name="email" type="email" required autoComplete="email" inputMode="email" defaultValue={initial?.email ?? ""} />
        <small>Your tickets are sent here.</small>
      </label>
      <label className="field">
        <span>Mobile number</span>
        <input
          name="phone"
          type="tel"
          required
          autoComplete="tel"
          inputMode="tel"
          placeholder="98765 43210"
          defaultValue={initial?.phone}
          aria-invalid={phoneError}
          aria-describedby="phone-help"
          onChange={() => phoneError && setPhoneError(false)}
        />
        <small id="phone-help" className={phoneError ? "!text-danger font-medium" : undefined}>
          {phoneError ? "Enter a 10-digit Indian mobile number." : "Indian mobile numbers only."}
        </small>
      </label>

      {withPasses ? (
        <fieldset className="field m-0 border-0 p-0">
          <legend className="mb-2 p-0"><span>Choose your passes</span></legend>
          <div className="flex flex-col gap-3">
            {passes.map((p) => {
              const look = passLook(p.name);
              const n = counts[p.tierId] ?? 0;
              const soldOut = p.available === 0;
              return (
                <div key={p.tierId} className={`o26-pass o26-pass-${look.style}${soldOut ? " o26-pass-soldout" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="o26-pass-name">{p.name}</p>
                    <p className="o26-pass-price">{formatInr(p.pricePaise)} <span>per person</span></p>
                    {look.perk && <p className="o26-pass-perk">★ {look.perk}</p>}
                    {soldOut ? (
                      <p className="o26-pass-left">Sold out</p>
                    ) : p.available <= FEW_LEFT ? (
                      <p className="o26-pass-left">Only {p.available} left</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2" role="group" aria-label={`${p.name} passes`}>
                    <button type="button" className="o26-stepper" aria-label={`Fewer ${p.name} passes`} disabled={n <= 0} onClick={() => stepPass(p, -1)}>
                      &minus;
                    </button>
                    <output className="font-display min-w-[2ch] text-center text-3xl font-semibold tabular-nums" aria-live="polite">{n}</output>
                    <button
                      type="button"
                      className="o26-stepper"
                      aria-label={`More ${p.name} passes`}
                      disabled={soldOut || n >= p.available || participants >= MAX_SEATS_PER_BOOKING}
                      onClick={() => stepPass(p, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="m-0 mt-3 flex items-baseline justify-between text-sm">
            <span className="text-muted">
              {participants === 0 ? "Add at least one pass" : `${participants} ${participants === 1 ? "person" : "people"} · up to ${MAX_SEATS_PER_BOOKING} per booking`}
            </span>
            <span className="font-display text-xl font-semibold tabular-nums">{formatInr(totalPaise)}</span>
          </p>
        </fieldset>
      ) : (
        <div className="field">
          <span id="participants-label">Number of participants</span>
          <div className="flex items-center gap-3" role="group" aria-labelledby="participants-label">
            <button type="button" className="o26-stepper" aria-label="Fewer participants" disabled={plain <= 1} onClick={() => step(-1)}>
              &minus;
            </button>
            <output
              className="font-display min-w-[3ch] text-center text-4xl font-semibold tabular-nums"
              aria-live="polite"
              aria-label={`${plain} ${plain === 1 ? "participant" : "participants"}`}
            >
              {plain}
            </output>
            <button
              type="button"
              className="o26-stepper"
              aria-label="More participants"
              disabled={plain >= MAX_SEATS_PER_BOOKING}
              onClick={() => step(1)}
            >
              +
            </button>
            <span className="text-sm text-muted">
              {plain === 1 ? "Just me" : `You + ${plain - 1} ${plain === 2 ? "friend" : "friends"}`}
            </span>
          </div>
          <small>One seat each, up to {MAX_SEATS_PER_BOOKING} per booking.</small>
        </div>
      )}

      <p className="m-0 text-sm text-muted">We use your name, email and phone only for this booking and its tickets.</p>

      <button type="submit" className="btn-primary flex items-center justify-center gap-2" disabled={busy || participants < 1}>
        {busy ? "One moment…" : "Continue to payment"}
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
    </form>
  );
}

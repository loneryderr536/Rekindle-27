"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { formatInr } from "@/lib/money";
import type { TierSeatCounts } from "@/server/admin/tiers";
import type { TierView } from "@/server/seats/listSeats";

const RUPEES = /^\d{1,7}(\.\d{1,2})?$/;
const toPaise = (rupees: string): number | null => (RUPEES.test(rupees.trim()) ? Math.round(parseFloat(rupees) * 100) : null);

const NO_SEATS: TierSeatCounts = { onSale: 0, sold: 0, held: 0, free: 0 };

async function send(method: "POST" | "PATCH", body: unknown, url = "/api/admin/tiers"): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    return j?.error?.message ?? "Request failed.";
  } catch {
    return "Network problem. Please try again.";
  }
}

/**
 * How many seats of this tier are on sale. Raising it reopens blocked seats or adds new ones;
 * lowering it takes free seats off sale (sold and held seats always stay).
 */
function SeatsControl({ tier, counts }: { tier: TierView; counts: TierSeatCounts }) {
  const router = useRouter();
  const [value, setValue] = useState(String(counts.onSale));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const min = counts.sold + counts.held;
  const n = /^\d{1,4}$/.test(value.trim()) ? Number(value) : NaN;
  const changed = Number.isInteger(n) && n !== counts.onSale;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!Number.isInteger(n) || n > 5000) return setErr("Enter a whole number up to 5000.");
    if (n < min) return setErr(`At least ${min} seats are sold or being booked, so it can't go below that.`);
    const diff = n - counts.onSale;
    const what = diff > 0 ? `add ${diff} seats to` : `remove ${-diff} unsold seats from`;
    if (!window.confirm(`${tier.name}: ${what} sale (${counts.onSale} → ${n})?`)) return;
    setBusy(true);
    const msg = await send("POST", { id: tier.id, seats: n }, "/api/admin/tiers/capacity");
    setBusy(false);
    setErr(msg);
    if (!msg) router.refresh();
  }

  return (
    <form onSubmit={save} className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={`seats-${tier.id}`}>Seats on sale for {tier.name}</label>
      <button type="button" className="btn-ghost !px-3 !py-1.5" aria-label={`50 fewer ${tier.name} seats`} disabled={busy}
        onClick={() => setValue(String(Math.max(min, (Number.isInteger(n) ? n : counts.onSale) - 50)))}>−50</button>
      <input id={`seats-${tier.id}`} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)}
        className="h-10 w-24 rounded-lg border border-line bg-white px-3 text-center tabular-nums" />
      <button type="button" className="btn-ghost !px-3 !py-1.5" aria-label={`50 more ${tier.name} seats`} disabled={busy}
        onClick={() => setValue(String(Math.min(5000, (Number.isInteger(n) ? n : counts.onSale) + 50)))}>+50</button>
      {changed && (
        <>
          <button type="submit" className="btn-primary !px-4 !py-1.5" disabled={busy}>{busy ? "Saving..." : "Save"}</button>
          <button type="button" className="btn-ghost !px-4 !py-1.5" disabled={busy} onClick={() => { setValue(String(counts.onSale)); setErr(null); }}>Undo</button>
        </>
      )}
      {err && <p role="alert" className="m-0 w-full text-sm text-danger">{err}</p>}
    </form>
  );
}

function TierRow({ tier, counts }: { tier: TierView; counts: TierSeatCounts }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tier.name);
  const [rupees, setRupees] = useState(String(tier.pricePaise / 100));
  const [color, setColor] = useState(tier.color);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const pricePaise = toPaise(rupees);
    if (pricePaise === null || pricePaise < 100) return setErr("Enter a price of at least ₹1 (up to 2 decimals).");
    setBusy(true);
    const msg = await send("PATCH", { id: tier.id, name, pricePaise, color });
    setBusy(false);
    setErr(msg);
    if (!msg) {
      setEditing(false);
      router.refresh();
    }
  }

  if (!editing) {
    return (
      <tr className="border-b border-line last:border-0">
        <td className="p-3 font-semibold">{tier.name}</td>
        <td className="p-3 tabular-nums">{formatInr(tier.pricePaise)}</td>
        <td className="p-3"><span className="inline-block size-5 rounded-full border border-line align-middle" style={{ background: tier.color }} /> <span className="font-mono text-xs">{tier.color}</span></td>
        <td className="p-3"><SeatsControl key={counts.onSale} tier={tier} counts={counts} /></td>
        <td className="p-3 text-sm tabular-nums text-muted">{counts.sold} sold · {counts.held} held · {counts.free} free</td>
        <td className="p-3 text-right"><button type="button" className="btn-ghost !px-4 !py-1.5" onClick={() => setEditing(true)}>Edit</button></td>
      </tr>
    );
  }
  return (
    <tr className="border-b border-line last:border-0">
      <td colSpan={6} className="p-3">
        <form onSubmit={save} className="flex flex-wrap items-end gap-3 max-sm:*:w-full">
          <label className="field"><span>Name</span><input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span>Price (₹)</span><input required inputMode="decimal" value={rupees} onChange={(e) => setRupees(e.target.value)} /></label>
          <label className="field"><span>Colour</span><input required type="color" value={color} onChange={(e) => setColor(e.target.value)} className="!h-11 !p-1" /></label>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving..." : "Save"}</button>
          <button type="button" className="btn-ghost" onClick={() => { setEditing(false); setErr(null); }}>Cancel</button>
          {err && <p role="alert" className="w-full text-sm text-danger">{err}</p>}
        </form>
      </td>
    </tr>
  );
}

export function TiersAdmin({ tiers, counts }: { tiers: TierView[]; counts: Record<string, TierSeatCounts> }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [rupees, setRupees] = useState("");
  const [color, setColor] = useState("#d4a017");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Cancel on the New tier form: forget what was typed and any error, so nothing is added. */
  function resetNew() {
    setName("");
    setRupees("");
    setColor("#d4a017");
    setErr(null);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    const pricePaise = toPaise(rupees);
    if (pricePaise === null || pricePaise < 100) return setErr("Enter a price of at least ₹1 (up to 2 decimals).");
    setBusy(true);
    const msg = await send("POST", { name, pricePaise, color });
    setBusy(false);
    setErr(msg);
    if (!msg) {
      setName(""); setRupees("");
      router.refresh();
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1 text-[15px] text-muted">
        <p className="m-0">A price change applies to new holds only. Guests already checking out pay the price they were shown.</p>
        <p className="m-0"><strong>Seats on sale:</strong> type a number (or use ±50) and press Save. Raising it adds seats to that pass; lowering it only removes unsold seats.</p>
      </div>
      <div className="overflow-x-auto o26-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr><th className="p-3">Tier</th><th className="p-3">Price</th><th className="p-3">Colour</th><th className="p-3">Seats on sale</th><th className="p-3">Booked</th><th className="p-3" /></tr>
          </thead>
          <tbody>{tiers.map((t) => <TierRow key={t.id} tier={t} counts={counts[t.id] ?? NO_SEATS} />)}</tbody>
        </table>
      </div>
      <form onSubmit={create} className="flex flex-wrap items-end gap-3 o26-card p-4 max-sm:*:w-full">
        <h2 className="w-full font-display text-xl font-bold text-plum">New tier</h2>
        <label className="field"><span>Name</span><input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span>Price (₹)</span><input required inputMode="decimal" value={rupees} onChange={(e) => setRupees(e.target.value)} /></label>
        <label className="field"><span>Colour</span><input required type="color" value={color} onChange={(e) => setColor(e.target.value)} className="!h-11 !p-1" /></label>
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Adding..." : "Add tier"}</button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={resetNew}>Cancel</button>
        {err && <p role="alert" className="w-full text-sm text-danger">{err}</p>}
      </form>
    </div>
  );
}

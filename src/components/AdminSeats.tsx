"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { SeatMap } from "@/components/SeatMap";
import { formatInr } from "@/lib/money";
import type { SeatView, TierView } from "@/server/seats/listSeats";

type Data = { seats: SeatView[]; tiers: TierView[] };
type Note = { ok: boolean; text: string };

type Reply = {
  ok: boolean;
  data: {
    blocked?: string[]; unblocked?: string[]; assigned?: string[]; skipped?: string[]; publicCode?: string;
    error?: { message?: string; details?: { seatIds?: string[] } };
  } | null;
};

async function post(path: string, body: unknown): Promise<Reply> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, data: await res.json().catch(() => null) };
  } catch {
    return { ok: false, data: { error: { message: "Network problem. Please try again." } } };
  }
}

export function AdminSeats({ initial }: { initial: Data }) {
  const [data, setData] = useState<Data>(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [tierId, setTierId] = useState(initial.tiers[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [compOpen, setCompOpen] = useState(false);
  const [comp, setComp] = useState({ name: "", email: "", phone: "" });
  const [cashOpen, setCashOpen] = useState(false);
  const [cash, setCash] = useState({ name: "", email: "", phone: "" });
  const [addTier, setAddTier] = useState(initial.tiers[0]?.id ?? "");
  const [addCount, setAddCount] = useState("");

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/seats", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as Data;
      setData(next);
      // Keep only selections that are still actionable after the refresh.
      const ok = new Set(next.seats.filter((s) => s.status === "available" || s.status === "blocked").map((s) => s.id));
      setSelected((cur) => cur.filter((id) => ok.has(id)));
    } catch {
      /* next poll will retry */
    }
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  const counts = useMemo(() => {
    const c = { available: 0, held: 0, sold: 0, blocked: 0 };
    for (const s of data.seats) c[s.status]++;
    return c;
  }, [data.seats]);

  const cashTotalPaise = useMemo(() => {
    const priceByTier = new Map(data.tiers.map((t) => [t.id, t.pricePaise]));
    const selectedSeats = new Set(selected);
    return data.seats
      .filter((s) => selectedSeats.has(s.id))
      .reduce((sum, s) => sum + (priceByTier.get(s.tierId) ?? 0), 0);
  }, [data.seats, data.tiers, selected]);

  function describe(r: Reply, success: string): Note {
    if (r.ok) return { ok: true, text: success };
    const e = r.data?.error;
    const ids: string[] = e?.details?.seatIds ?? [];
    const labels = ids.map((id) => data.seats.find((s) => s.id === id)?.label).filter(Boolean);
    return { ok: false, text: `${e?.message ?? "Request failed."}${labels.length ? ` (${labels.join(", ")})` : ""}` };
  }

  async function run(body: Record<string, unknown>, success: (d: NonNullable<Reply["data"]>) => string) {
    setBusy(true);
    setNote(null);
    const r = await post("/api/admin/seats", { ...body, seatIds: selected });
    setNote(describe(r, r.ok && r.data ? success(r.data) : ""));
    if (r.ok) setSelected([]);
    await refresh();
    setBusy(false);
  }

  async function submitComp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const r = await post("/api/admin/comp", { seatIds: selected, ...comp });
    setNote(describe(r, r.ok ? `Comp issued: booking ${r.data?.publicCode}. Tickets are being emailed.` : ""));
    if (r.ok) {
      setSelected([]);
      setCompOpen(false);
      setComp({ name: "", email: "", phone: "" });
    }
    await refresh();
    setBusy(false);
  }

  async function submitCash(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const r = await post("/api/admin/cash-sale", { seatIds: selected, ...cash });
    setNote(describe(r, r.ok ? `Cash sale recorded: booking ${r.data?.publicCode}. Tickets are being emailed.` : ""));
    if (r.ok) {
      setSelected([]);
      setCashOpen(false);
      setCash({ name: "", email: "", phone: "" });
    }
    await refresh();
    setBusy(false);
  }

  const onSaleByTier = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of data.seats) if (s.status !== "blocked") m.set(s.tierId, (m.get(s.tierId) ?? 0) + 1);
    return m;
  }, [data.seats]);

  async function submitAdd(e: FormEvent) {
    e.preventDefault();
    const count = Number(addCount);
    if (!/^\d{1,4}$/.test(addCount.trim()) || count < 1 || count > 2000) {
      return setNote({ ok: false, text: "Enter how many seats to add: a whole number from 1 to 2000." });
    }
    const tier = data.tiers.find((t) => t.id === addTier);
    if (!tier) return setNote({ ok: false, text: "Pick a tier." });
    if (!window.confirm(`Add ${count} new ${tier.name} seats? They go on sale straight away.`)) return;
    setBusy(true);
    setNote(null);
    const r = await post("/api/admin/seats/add", { tierId: addTier, count });
    const d = r.data as { onSale?: number } | null;
    setNote(describe(r, `Added ${count} ${tier.name} seats. ${tier.name} now has ${d?.onSale ?? "?"} seats on sale.`));
    if (r.ok) setAddCount("");
    await refresh();
    setBusy(false);
  }

  const none = selected.length === 0 || busy;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {counts.available} available, {counts.blocked} blocked, {counts.held} held, {counts.sold} sold.
        Dashed dark seats are blocked. Held and sold seats cannot be selected.
      </p>
      <form onSubmit={submitAdd} className="o26-card flex flex-wrap items-end gap-4 p-5">
        <div className="w-full">
          <h2 className="m-0 font-display text-2xl font-bold text-plum">Add seats</h2>
          <p className="m-0 mt-1 text-[15px] text-muted">New seats go on sale straight away, so more people can register for that pass.</p>
        </div>
        <label className="field">
          <span>How many seats</span>
          <input required inputMode="numeric" placeholder="e.g. 100" value={addCount} onChange={(e) => setAddCount(e.target.value)} className="w-40" />
        </label>
        <label className="field">
          <span>Tier</span>
          <select value={addTier} onChange={(e) => setAddTier(e.target.value)} className="min-w-48">
            {data.tiers.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({onSaleByTier.get(t.id) ?? 0} on sale)</option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn-primary" disabled={busy || !addTier}>{busy ? "Adding..." : "Add seats"}</button>
      </form>

      <div className="flex flex-wrap items-center gap-2 o26-card p-3">
        <span className="mr-2 text-sm font-semibold">{selected.length} selected</span>
        <button type="button" className="btn-primary" disabled={none} onClick={() => run({ action: "block" }, (d) => `Blocked ${d.blocked?.length ?? 0}, skipped ${d.skipped?.length ?? 0}.`)}>Block</button>
        <button type="button" className="btn-primary" disabled={none} onClick={() => run({ action: "unblock" }, (d) => `Unblocked ${d.unblocked?.length ?? 0}, skipped ${d.skipped?.length ?? 0}.`)}>Unblock</button>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">Tier</span>
          <select value={tierId} onChange={(e) => setTierId(e.target.value)} className="rounded-lg border border-line bg-white px-2 py-2">
            {data.tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <button type="button" className="btn-ghost" disabled={none || !tierId} onClick={() => run({ action: "assignTier", tierId }, (d) => `Moved ${d.assigned?.length ?? 0} seats to the tier.`)}>Assign to tier</button>
        <button type="button" className="btn-ghost" disabled={none} onClick={() => setCompOpen((o) => !o)}>Issue comp</button>
        <button type="button" className="btn-ghost" disabled={none} onClick={() => setCashOpen((o) => !o)}>Sell for cash</button>
      </div>

      {cashOpen && (
        <form onSubmit={submitCash} className="grid gap-3 o26-card p-4 sm:grid-cols-3">
          <label className="field"><span>Buyer name</span>
            <input required minLength={2} maxLength={80} value={cash.name} onChange={(e) => setCash({ ...cash, name: e.target.value })} /></label>
          <label className="field"><span>Email</span>
            <input required type="email" value={cash.email} onChange={(e) => setCash({ ...cash, email: e.target.value })} /></label>
          <label className="field"><span>Mobile</span>
            <input required inputMode="tel" value={cash.phone} onChange={(e) => setCash({ ...cash, phone: e.target.value })} /></label>
          <div className="sm:col-span-3 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">Total due: {formatInr(cashTotalPaise)}</span>
            <button type="submit" className="btn-primary" disabled={none}>
              {busy ? "Recording..." : `Record cash sale for ${selected.length} seat(s)`}
            </button>
          </div>
        </form>
      )}

      {compOpen && (
        <form onSubmit={submitComp} className="grid gap-3 o26-card p-4 sm:grid-cols-3">
          <label className="field"><span>Guest name</span>
            <input required minLength={2} maxLength={80} value={comp.name} onChange={(e) => setComp({ ...comp, name: e.target.value })} /></label>
          <label className="field"><span>Email</span>
            <input required type="email" value={comp.email} onChange={(e) => setComp({ ...comp, email: e.target.value })} /></label>
          <label className="field"><span>Mobile</span>
            <input required inputMode="tel" value={comp.phone} onChange={(e) => setComp({ ...comp, phone: e.target.value })} /></label>
          <div className="sm:col-span-3">
            <button type="submit" className="btn-primary" disabled={none}>{busy ? "Issuing..." : `Issue comp for ${selected.length} seat(s)`}</button>
          </div>
        </form>
      )}

      {note && <p role="status" className={note.ok ? "text-sm font-medium" : "text-sm font-medium text-danger"}>{note.text}</p>}

      {/* SeatMap is styled for the dark seat-selection page (near-white text), so it needs a navy
          background here too — a white card made it almost unreadable. */}
      <div className="o26-navy overflow-hidden rounded-[28px]">
        <SeatMap
          seats={data.seats}
          tiers={data.tiers}
          selected={selected}
          maxSelectable={1000}
          adminMode
          onToggle={(id) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))}
        />
      </div>
    </div>
  );
}

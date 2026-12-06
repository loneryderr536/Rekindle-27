import { ParticleFlow } from "@/components/ParticleFlow";
import { passLook } from "@/lib/passes";

type Props = {
  /** QR image URL; ignored when `locked`. */
  qr: string;
  tierName: string;
  index: number;
  count: number;
  eventName: string;
  longDate: string;
  hallLine: string;
  gatesOpen: string;
  orderCode: string;
  holder: string;
  /** Payment not verified yet: no real QR exists, so a blurred placeholder sits behind a lock. */
  locked?: boolean;
};

const FLAME = "linear-gradient(115deg, #ff7a2e 0%, #b8320f 42%, #0a5470 100%)";
const SILVER = "linear-gradient(115deg, #eef1f5 0%, #aab3bf 38%, #5c6678 72%, #283042 100%)";
const BRUSH = "repeating-linear-gradient(105deg, rgba(255,255,255,0.07) 0 2px, rgba(255,255,255,0) 2px 5px)";
const LOGO = "/landing/logo.png";
/** Half-circle bites where the stub meets the QR panel, like a torn ticket. */
const NOTCH_MASK =
  "radial-gradient(circle at calc(100% - 300px) 0, #0000 16px, #000 16.5px) top / 100% 51% no-repeat, " +
  "radial-gradient(circle at calc(100% - 300px) 100%, #0000 16px, #000 16.5px) bottom / 100% 51% no-repeat";

/**
 * The desktop ticket: a wide landscape card (pass art and details on the left, the gate QR on the
 * right). Phones keep the portrait TicketCard. Silver passes get brushed silver, Regular the flame.
 */
export function TicketLandscape(p: Props) {
  const look = passLook(p.tierName);
  const silver = look.style === "silver";
  const ink = silver ? "#111827" : "#FDFBF4";
  const soft = silver ? "rgba(17,24,39,0.7)" : "rgba(253,251,244,0.78)";
  const label = p.count > 1 ? `Ticket ${p.index} of ${p.count}` : "Your ticket";
  const file = `${p.orderCode}-ticket-${p.index}`.replace(/[^A-Za-z0-9_-]+/g, "-");

  return (
    <article aria-label={`${label}, ${p.tierName} pass`} className="flex flex-col items-center gap-4">
      <div
        className="relative w-full max-w-[920px] overflow-hidden rounded-[28px] shadow-[0_30px_70px_rgba(0,0,0,0.45)]"
        style={{ height: 340, mask: NOTCH_MASK, WebkitMask: NOTCH_MASK }}
      >
        <div className="absolute inset-0 flex">
          {/* Stub: pass art and details */}
          <div className="relative flex min-w-0 flex-1 gap-8 p-9" style={{ background: silver ? `${BRUSH}, ${SILVER}` : FLAME, color: ink }}>
            <div aria-hidden="true" className="tk-sheen pointer-events-none absolute -top-1/4 left-0 h-[150%] w-1/3" style={{ background: "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.35) 50%, rgba(255,255,255,0) 100%)" }} />
            <div className="flex shrink-0 flex-col items-center justify-between">
              {/* eslint-disable-next-line @next/next/no-img-element -- static brand asset with a glow filter */}
              <img className="lg-glow" src={LOGO} alt="" width={150} height={171} style={{ width: 150, height: 171 }} />
              <span
                className="rounded-full px-4 py-1.5 text-sm font-bold uppercase tracking-[2px]"
                style={{
                  background: silver ? "linear-gradient(100deg, #9CA3AF, #F3F4F6 45%, #D1D5DB 60%, #9CA3AF)" : "#F9A90B",
                  color: silver ? "#1F2937" : "#0B1020",
                  boxShadow: silver ? "0 0 16px rgba(255,255,255,0.6)" : "0 0 16px rgba(249,169,11,0.55)",
                }}
              >
                {p.tierName} pass
              </span>
            </div>
            <div className="relative flex min-w-0 flex-1 flex-col justify-between">
              <div>
                <p className="m-0 text-sm font-semibold uppercase tracking-[3px]" style={{ color: soft }}>ONE·26</p>
                <h3 className="font-display m-0 text-[44px] font-semibold leading-tight">{p.eventName}</h3>
                {look.perk && <p className="m-0 mt-1 text-base font-semibold">★ {look.perk}</p>}
              </div>
              <dl className="m-0 grid grid-cols-2 gap-x-8 gap-y-3 text-[15px]">
                <div><dt style={{ color: soft }}>Date</dt><dd className="m-0 font-display text-xl font-semibold">{p.longDate}</dd></div>
                <div><dt style={{ color: soft }}>Gates open</dt><dd className="m-0 font-display text-xl font-semibold">{p.gatesOpen}</dd></div>
                <div><dt style={{ color: soft }}>Venue</dt><dd className="m-0 font-semibold">{p.hallLine}</dd></div>
                <div><dt style={{ color: soft }}>Order · {label}</dt><dd className="m-0 font-semibold tracking-wide">{p.orderCode}</dd></div>
              </dl>
              <p className="m-0 text-sm" style={{ color: soft }}>{p.holder}</p>
            </div>
          </div>
          {/* Perforation */}
          <div aria-hidden="true" className="w-0 border-l-[3px] border-dashed" style={{ borderColor: silver ? "rgba(255,255,255,0.7)" : "rgba(253,251,244,0.55)", background: silver ? "#5c6678" : "#0a5470" }} />
          {/* QR panel */}
          <div className="relative flex w-[300px] shrink-0 flex-col items-center justify-center gap-3 bg-[#FDFBF4] text-[#0B1020]">
            <span className="text-xs font-semibold uppercase tracking-[2px] text-[#6b6b6b]">Scan at the gate</span>
            {p.locked ? (
              // No QR exists until the payment is verified: flowing grains hold its place behind a lock.
              <div className="relative h-[210px] w-[210px] overflow-hidden rounded-xl ring-1 ring-[#0B1020]/10">
                {/* A plain, blurred stand-in for the QR (nothing scannable), then the moving grains over it. */}
                {/* eslint-disable-next-line @next/next/no-img-element -- decorative placeholder */}
                <img src="/payment/locked-qr.svg" alt="" className="absolute inset-0 h-full w-full scale-110 opacity-25" style={{ filter: "blur(10px)" }} />
                <div className="absolute inset-0 bg-[#FDFBF4]/55 backdrop-blur-md" />
                <div className="absolute inset-0"><ParticleFlow /></div>
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-[#0B1020]">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0B1020]/85 ring-2 ring-[#F9A90B]">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#F9A90B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
                    </svg>
                  </span>
                  <span className="px-4 text-sm font-semibold [text-shadow:0_0_8px_#FDFBF4,0_0_2px_#FDFBF4]">Unlocks when your payment is verified</span>
                </div>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- server-rendered QR image
              <img src={p.qr} alt={`QR code for ${label.toLowerCase()}`} width={210} height={210} className="block rounded-xl" />
            )}
            <span className="text-xs text-[#6b6b6b]">{p.locked ? "Pending verification" : "One person per QR"}</span>
          </div>
        </div>
      </div>
      {!p.locked && (
        <a
          href={p.qr}
          download={`${file}.png`}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#F9A90B] px-6 py-2.5 font-display text-base font-semibold text-[#0B1020] shadow-[0_0_24px_rgba(249,169,11,0.45)] transition-transform hover:scale-105"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>
          Download QR{p.count > 1 ? ` · ticket ${p.index}` : ""}
        </a>
      )}
    </article>
  );
}

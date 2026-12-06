import { ParticleFlow } from "@/components/ParticleFlow";
import { TicketFace } from "@/components/TicketCard";
import { describePicks } from "@/lib/passes";

/**
 * A glimpse of the ticket while the payment is being verified: the real card design, but the gate QR
 * is a blurred placeholder behind a lock. No real ticket exists yet (tickets, and their QR tokens,
 * are only created when an admin approves the payment), so there is nothing here anyone could scan.
 */
export function LockedTicketPreview({
  tierNames, eventName, shortDate,
}: { tierNames: string[]; eventName: string; shortDate: string }) {
  const count = tierNames.length;
  const byPass = [...new Set(tierNames)].map((name) => ({ name, count: tierNames.filter((t) => t === name).length }));
  return (
    <div className="flex flex-col items-center">
      <div className="relative" aria-label="Ticket preview, locked until payment is verified" role="img">
        <div aria-hidden="true" style={{ filter: "saturate(0.75)" }}>
          <TicketFace pending tierName={tierNames[0]} qr="/payment/locked-qr.svg" index={1} count={count} eventName={eventName} shortDate={shortDate} />
        </div>
        {/* Over the QR window: flowing grains and a lock, so only the card's top half reads clearly. */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 flex flex-col items-center justify-center gap-2 overflow-hidden rounded-b-[20px] text-center"
          style={{ top: 196, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", background: "rgba(253, 251, 244, 0.12)" }}
        >
          <div className="absolute inset-0">
            <ParticleFlow />
          </div>
          <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-[#0B1020]/80 ring-1 ring-[#F9A90B]">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#F9A90B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </span>
          <span className="relative px-6 text-sm font-semibold text-[#FDFBF4] [text-shadow:0_1px_6px_rgba(0,0,0,0.8)]">Unlocks when your payment is verified</span>
        </div>
      </div>
      <p className="m-0 mt-10 text-sm text-[#E6E3DA]">
        {describePicks(byPass)}{count > 1 && " · one QR code per person"}
      </p>
    </div>
  );
}

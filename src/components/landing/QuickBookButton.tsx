import Link from "next/link";
import { EVENT } from "@/lib/event";
import { LINKS } from "./links";

/**
 * Always-visible "Book tickets" pill on the landing page, so a guest can jump straight to booking
 * without scrolling through the story. Sits under the header (z 50) so the mobile menu still covers it.
 */
export function QuickBookButton() {
  return (
    <Link href={LINKS.register} className="o26-quickbook o26-ff-fredoka" aria-label={`Book tickets, ${EVENT.entryFee} per person`}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 9V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6Z" />
        <path d="M14 5v14" strokeDasharray="2 2.5" />
      </svg>
      <span>Book tickets</span>
      <span className="o26-quickbook-price">{EVENT.entryFee}</span>
    </Link>
  );
}

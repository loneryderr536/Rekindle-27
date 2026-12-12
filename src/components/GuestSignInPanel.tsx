import { FindBookingForm } from "@/components/FindBookingForm";
import { GuestSignIn } from "@/components/GuestSignIn";

/**
 * The guest sign-in on the public site: open tickets with a booking code, or sign in to see every
 * booking. Staff sign in on their own pages (/admin/login and /scan/login), never here.
 */
export function GuestSignInPanel({ next }: { next: string }) {
  return (
    <div className="space-y-6">
      {/* Works without any email: the booking code is on the booking page the guest landed on after paying. */}
      <div className="space-y-3">
        <p className="m-0 text-sm text-muted">Open your tickets with your booking code and mobile number.</p>
        <FindBookingForm submitLabel="Open my tickets" />
      </div>
      <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-widest text-muted" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />or sign in to see all your bookings<span className="h-px flex-1 bg-line" />
      </div>
      <GuestSignIn next={next} />
    </div>
  );
}

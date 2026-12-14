import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { AutoRefresh } from "@/components/AutoRefresh";
import { LockedTicketPreview } from "@/components/LockedTicketPreview";
import { UpiPayPanel } from "@/components/UpiPayPanel";
import { TicketSet } from "@/components/TicketCarousel";
import { TicketLandscape } from "@/components/TicketLandscape";
import { TicketUnlockCelebration } from "@/components/TicketUnlockCelebration";
import { BrandPage, PageIntro } from "@/components/landing/BrandPage";
import { bookingStatusLabel } from "@/lib/bookingStatus";
import { holdLapsed, verifyingSeatText } from "@/lib/bookingView";
import { CONTACT, EVENT } from "@/lib/event";
import { env } from "@/lib/env";
import { formatInr } from "@/lib/money";
import { BANK_QR, bankQrWithAmount, VERIFY_WITHIN_HOURS } from "@/lib/upi";
import { countHeldSeats, getBookingByAccessToken } from "@/server/tickets/loadBooking";
import { ticketsVisible } from "@/server/tickets/visibility";
import { postPaymentRedirect } from "./postPaymentRedirect";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your booking", robots: { index: false } };

const PENDING_REFRESH_MS = 5000;
/** While an admin checks the bank, look for their decision every 30 s. */
const VERIFYING_REFRESH_MS = 30_000;

const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ paid?: string | string[] }>;
}) {
  const { token } = await params;
  const b = await getBookingByAccessToken(token);
  if (!b) notFound();

  // Straight after paying, a signed-in owner of a paid booking lands on My bookings (never a pending one).
  const { paid } = await searchParams;
  const to = await postPaymentRedirect(b, paid);
  if (to) redirect(to);

  const showTickets = ticketsVisible(b.status);
  const upi = env.PAYMENT_MODE === "upi";
  const now = new Date();
  // A lapsed UPI hold reads as expired at once, without waiting for the cleanup job.
  const status = upi && holdLapsed(b, now) ? "expired" : b.status;
  const seatsHeld = status === "verifying" ? await countHeldSeats(b.id) : 0;
  const hallLine = `${EVENT.venue} · ${EVENT.hall}`;
  // Manual UPI: an unpaid (or just-expired) booking is paid right here, by QR + UTR.
  const payHere = upi && (status === "pending" || status === "expired");
  const wide = payHere || showTickets || status === "verifying";
  const qrImage = (text: string) =>
    QRCode.toDataURL(text, { errorCorrectionLevel: "M", margin: 2, width: 464, color: { dark: "#0B1020", light: "#FFFFFF" } });
  const [amountQr, bankQr] = payHere
    ? await Promise.all([qrImage(bankQrWithAmount(b.amountPaise)), qrImage(BANK_QR)])
    : ["", ""];

  return (
    <BrandPage dark={showTickets || status === "verifying" ? "ticket" : undefined}>
      {status === "pending" && !upi && <AutoRefresh ms={PENDING_REFRESH_MS} />}
      {status === "verifying" && <AutoRefresh ms={VERIFYING_REFRESH_MS} />}
      {showTickets && <TicketUnlockCelebration publicCode={b.publicCode} />}
      {/* Phones: one narrow column. Desktop: wider, so the pay steps sit side by side and tickets go landscape. */}
      {/* Flex column so a confirmed booking can show its tickets first (order), right under the title. */}
      <section className={`mx-auto flex w-full max-w-xl flex-col px-6 pb-[clamp(56px,7vw,104px)] pt-[clamp(40px,6vw,72px)] ${wide ? "lg:max-w-6xl" : ""}`}>
        <div className="order-[-2]">
        <PageIntro
          eyebrow={`ONE·26 · ${EVENT.name}`}
          title={<>Booking <span className="o26-hot">{b.publicCode}</span></>}
          lead={`${EVENT.date}, ${EVENT.venue}`}
        />
        </div>
        <div className="o26-card mt-8 p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`rounded-full px-3 py-1 text-sm font-semibold ${
              showTickets ? "bg-marigold text-ink" : "bg-sand text-ink ring-1 ring-line"
            }`}
          >
            {bookingStatusLabel(status)}
          </span>
          <span className="text-muted">{b.name}</span>
          <span className="ml-auto font-semibold tabular-nums">{formatInr(b.amountPaise)}</span>
        </div>

        {status === "pending" && upi && (
          <p className="mt-4">
            Your seats are on hold. Pay by UPI below, then enter your UTR number so we can verify the payment.
          </p>
        )}
        {status === "verifying" && (
          <div className="mt-4 space-y-2" aria-live="polite">
            <p className="m-0">
              <strong>Thank you! We&apos;ve received your payment details.</strong> Our team checks every UPI payment
              against the bank statement by hand. This usually takes up to {VERIFY_WITHIN_HOURS} hours.
            </p>
            <p className="m-0 text-sm text-muted">
              UTR <span className="font-semibold tabular-nums tracking-wider">{b.upiRef}</span>
              {b.paymentSubmittedAt && <> · submitted {dateTime.format(b.paymentSubmittedAt)}</>}
            </p>
            <p className="m-0 text-sm text-muted">
              {verifyingSeatText(seatsHeld, b.seatCount)} Keep this page bookmarked: it updates by itself, and we&apos;ll email
              your tickets to {b.email} the moment the payment is confirmed.
            </p>
          </div>
        )}
        {status === "rejected" && (
          <div className="mt-4 space-y-2">
            <p className="m-0">
              <strong>We could not find this payment in our bank account</strong>, so no tickets were issued and the
              seats were released.
            </p>
            {b.rejectionReason && <p className="m-0 text-sm">Reason from our team: <em>{b.rejectionReason}</em></p>}
            <p className="m-0 text-sm text-muted">
              If money left your account, reply to the email we sent to {b.email} with a screenshot of the payment
              (UTR {b.upiRef ?? "—"}), or call us on{" "}
              <a href={`tel:${CONTACT.phone}`} className="underline">{CONTACT.phoneDisplay}</a>, and we&apos;ll sort it out.
              Otherwise you can{" "}
              <Link href="/register" className="underline">book again</Link>.
            </p>
          </div>
        )}
        {status === "pending" && !upi && (
          <p className="mt-4" aria-live="polite">
            We&apos;re waiting for your bank to confirm the payment. This page updates on its own and your tickets
            appear here once it&apos;s confirmed.
          </p>
        )}
        {status === "expired" && upi && (
          <p className="mt-4">
            Your seat hold ran out. <strong>Already paid?</strong> Enter your UTR below and we&apos;ll verify it. Not paid
            yet? <Link href="/register" className="underline">Start a new booking</Link>.
          </p>
        )}
        {status === "expired" && !upi && (
          <p className="mt-4">
            This booking expired before payment was completed. <Link href="/register" className="underline">Book again</Link>.
          </p>
        )}
        {status === "cancelled" && (
          <p className="mt-4">
            This booking has been cancelled and its tickets are no longer valid.
            {b.refundAmountPaise ? (
              <>
                {" "}Our team will refund your payment of {formatInr(b.refundAmountPaise)}. Questions? Call us on{" "}
                <a href={`tel:${CONTACT.phone}`} className="underline">{CONTACT.phoneDisplay}</a>.
              </>
            ) : null}
          </p>
        )}
        {(status === "refund_due" || status === "refunded") && (
          <p className="mt-4">
            {status === "refunded"
              ? `Your payment of ${formatInr(b.refundAmountPaise ?? b.amountPaise)} has been refunded.`
              : b.paidAt
                ? "This booking has been cancelled. Your payment will be refunded to your original payment method."
                : "We could not confirm your seats. Your payment will be refunded to your original payment method."}
          </p>
        )}
        {showTickets && (
          <>
            <p className="mt-4 text-muted">Show one code per person at the gate. Use Download QR under each ticket to save it. We&apos;ve also emailed these to {b.email}.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <a href={`/api/tickets/${token}/pass`} className="btn-ghost" download>Download all tickets (PDF)</a>
              <a href={`/api/tickets/${token}/invoice`} className="btn-ghost" download>Download receipt (PDF)</a>
            </div>
          </>
        )}
        </div>

        {(payHere || status === "verifying" || showTickets) && (
          <p className="o26-card mt-4 mb-0 px-6 py-4 text-sm">
            <strong>Save your booking code: <span className="font-mono tracking-widest">{b.publicCode}</span>.</strong>{" "}
            To open this page again, go to <Link href="/sign-in" className="font-semibold text-inherit underline">My bookings</Link> and enter
            the code with your mobile number.
          </p>
        )}

        {payHere && (
          <UpiPayPanel
            accessToken={b.accessToken}
            publicCode={b.publicCode}
            amountPaise={b.amountPaise}
            holdExpiresAt={status === "pending" ? b.holdExpiresAt.toISOString() : null}
            serverNow={now.toISOString()}
            qrDataUrl={amountQr}
            bankQrDataUrl={bankQr}
          />
        )}

        {status === "verifying" ? (
          <div className="relative mt-10">
            <div className="relative mb-2 text-center">
              <p className="m-0 text-sm text-[#E6E3DA]">A glimpse of your ticket</p>
              <h2 className="font-display m-0 text-[28px] font-semibold">ONE·26 {EVENT.name}</h2>
            </div>
            <div className="lg:hidden">
              <LockedTicketPreview tierNames={b.tickets.map((t) => t.tierName)} eventName={EVENT.name} shortDate={EVENT.shortDate} />
            </div>
            <div className="mt-6 hidden flex-col gap-10 lg:flex">
              {/* One locked glimpse per pass type in the booking (not per seat), so it stays short. */}
              {[...new Set(b.tickets.map((t) => t.tierName))].map((tierName) => (
                <TicketLandscape
                  key={tierName}
                  locked
                  qr=""
                  tierName={tierName}
                  index={b.tickets.findIndex((t) => t.tierName === tierName) + 1}
                  count={b.tickets.length}
                  eventName={EVENT.name}
                  longDate={EVENT.longDate}
                  hallLine={hallLine}
                  gatesOpen={EVENT.gatesOpen}
                  orderCode={b.publicCode}
                  holder={b.name}
                />
              ))}
              <p className="m-0 text-center text-sm text-[#E6E3DA]">
                {b.tickets.length} {b.tickets.length === 1 ? "ticket" : "tickets"} in this booking · one QR code per person once verified
              </p>
            </div>
          </div>
        ) : payHere || status === "rejected" ? null : showTickets ? (
          // The tickets are the point of this page once confirmed: shown first, details underneath.
          <div className="relative order-[-1] mt-8 mb-4">
            <div className="relative text-center">
              <p className="m-0 text-sm text-[#E6E3DA]">{EVENT.longDate}</p>
              <h2 className="font-display m-0 text-[28px] font-semibold">ONE·26 {EVENT.name}</h2>
            </div>
            <div className="lg:hidden">
            <TicketSet
              tickets={b.tickets.flatMap((t) =>
                t.token ? [{ token: t.token, qr: `/api/tickets/qr/${t.token}`, tierName: t.tierName }] : [],
              )}
              orderCode={b.publicCode}
              holder={b.name}
              eventName={EVENT.name}
              shortDate={EVENT.shortDate}
              longDate={EVENT.longDate}
              hallLine={hallLine}
              gatesOpen={EVENT.gatesOpen}
            />
            </div>
            <div className="mt-8 hidden flex-col gap-12 lg:flex">
              {b.tickets.map((t, i) =>
                t.token ? (
                  <TicketLandscape
                    key={t.token}
                    qr={`/api/tickets/qr/${t.token}`}
                    tierName={t.tierName}
                    index={i + 1}
                    count={b.tickets.length}
                    eventName={EVENT.name}
                    longDate={EVENT.longDate}
                    hallLine={hallLine}
                    gatesOpen={EVENT.gatesOpen}
                    orderCode={b.publicCode}
                    holder={b.name}
                  />
                ) : null,
              )}
            </div>
          </div>
        ) : (
          <ul className="mt-6 space-y-5">
            {b.tickets.map((t, i) => (
              <li key={t.token ?? i} className="ticket-stub shadow-[0_20px_40px_rgba(11,16,32,0.08)]">
                <div className="flex items-baseline gap-3 py-3">
                  <span className="font-display text-2xl font-semibold">Ticket {i + 1}</span>
                  <span className="text-muted">{t.tierName}</span>
                  <span className="ml-auto tabular-nums">{formatInr(t.pricePaise)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </BrandPage>
  );
}

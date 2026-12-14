import type { Metadata } from "next";
import Link from "next/link";
import { AttendeeForm } from "@/components/AttendeeForm";
import { BrandPage, RegisterSteps } from "@/components/landing/BrandPage";
import { LINKS } from "@/components/landing/links";
import { CONTACT, EVENT } from "@/lib/event";
import { isDatabaseDown } from "@/db/isDatabaseDown";
import { formatInr } from "@/lib/money";
import { passLook, type PassOption } from "@/lib/passes";
import { VERIFY_WITHIN_HOURS } from "@/lib/upi";
import { listPassOptions } from "@/server/seats/passOptions";

export const metadata: Metadata = { title: "Register" };
// Pass prices and seats left come from the database on every visit.
export const dynamic = "force-dynamic";

/** "Silver ₹500 (front seating) · Regular ₹300", or the static fee if the database is unreachable. */
function feeLine(passes: PassOption[]): string {
  if (passes.length === 0) return `Entry ${EVENT.entryFee} per person`;
  return passes
    .map((p) => {
      const perk = passLook(p.name).perk;
      return `${p.name} ${formatInr(p.pricePaise).replace(/\.00$/, "")}${perk ? ` (${perk.toLowerCase()})` : ""}`;
    })
    .join(" · ");
}

const row = { display: "flex", gap: 12, alignItems: "center" } as const;

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      {children}
    </svg>
  );
}

export default async function RegisterPage() {
  const passes = await listPassOptions().catch((e: unknown) => {
    // No booking can be made while the database is down, so say so (error.tsx) instead of showing a form without passes.
    if (isDatabaseDown(e)) throw e;
    return [] as PassOption[];
  });
  return (
    <BrandPage current="register">
      <section className="o26-navy" style={{ position: "relative", borderRadius: "0 0 48px 48px", padding: "clamp(36px, 5vw, 64px) 0 clamp(120px, 14vw, 180px)" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 12, color: "#FDFBF4" }}>
          <div className="p-in p-d1"><RegisterSteps current={1} /></div>
          <span className="p-in p-d1 p-eyebrow" style={{ marginTop: 8 }}>Registration · ONE·26</span>
          <h1 className="p-in p-d2 p-h1 o26-ff-fredoka" style={{ fontSize: "clamp(44px, 6.6vw, 86px)" }}>Save your seat.</h1>
          <p className="p-in p-d3 p-lead" style={{ fontSize: "clamp(16px, 1.6vw, 19px)" }}>
            Tell us who&apos;s coming and pick your passes. Next you&apos;ll confirm your order and pay to secure your spot.
          </p>
        </div>
      </section>
      <section style={{ maxWidth: 1200, margin: "clamp(-150px, -11vw, -96px) auto 0", width: "100%", padding: "0 24px clamp(56px, 7vw, 96px)", boxSizing: "border-box", position: "relative" }}>
        <div className="p-in p-d4 o26-reg-card">
          <div className="o26-reg-night">
            <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: 2, color: "#F9A90B" }}>THE NIGHT</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, fontSize: 16 }}>
              <span style={row}>
                <Icon><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon>
                Tue, 26 January 2027 · {EVENT.gatesOpen}
              </span>
              <span style={row}>
                <Icon><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Icon>
                {EVENT.place}
              </span>
              <span style={row}>
                <Icon><path d="M3 9a3 3 0 0 0 0 6v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3a3 3 0 0 0 0-6V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z" /><path d="M13 5v2M13 11v2M13 17v2" /></Icon>
                {feeLine(passes)}
              </span>
            </div>
            {/* Desktop only: the form column is taller, so this side explains the passes and the steps. */}
            <div className="o26-reg-extra">
              {passes.length > 0 && (
                <div className="o26-reg-passes">
                  {passes.map((p) => {
                    const look = passLook(p.name);
                    return (
                      <div key={p.tierId} className={`o26-reg-pass o26-reg-pass-${look.style}`}>
                        <span className="o26-reg-pass-name">{p.name}</span>
                        <span className="o26-reg-pass-price o26-ff-fredoka">{formatInr(p.pricePaise).replace(/\.00$/, "")}</span>
                        <span className="o26-reg-pass-perk">{look.perk ?? "General seating"}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div>
                <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: 2, color: "#F9A90B" }}>HOW IT WORKS</span>
                <ol className="o26-reg-steps">
                  <li><strong>Pick your passes</strong><span>Mix Silver and Regular in one booking, up to 6 people.</span></li>
                  <li><strong>Pay by UPI</strong><span>Scan the QR with any UPI app, then enter the 12-digit UTR.</span></li>
                  <li><strong>We verify</strong><span>Our team checks the bank, usually within {VERIFY_WITHIN_HOURS} hours.</span></li>
                  <li><strong>Get your QR tickets</strong><span>On your booking page and by email. Show one per person at the gate.</span></li>
                </ol>
              </div>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: "rgba(253, 251, 244, 0.85)" }}>
                Questions? Call{" "}
                <a href={`tel:${CONTACT.phone}`} style={{ color: "#F9A90B", fontWeight: 600 }}>{CONTACT.phoneDisplay}</a>
              </p>
            </div>
            <div style={{ flexGrow: 1, minHeight: 12 }} />
            <div style={{ padding: "18px 20px", borderRadius: 20, background: "rgba(253, 251, 244, 0.1)", fontSize: 15, lineHeight: 1.6 }}>
              Leading the evening: <strong style={{ fontWeight: 600 }}>Immanuel Henry, Cherry George Cherian &amp; Unarv Band</strong>.{" "}
              <Link href={LINKS.lineup} style={{ color: "#F9A90B", fontWeight: 600 }}>See the line-up</Link>
            </div>
          </div>
          <section className="o26-reg-form" aria-labelledby="details-h">
            <h2 id="details-h" className="font-display m-0 mb-5 text-3xl font-semibold">Your details</h2>
            <AttendeeForm passes={passes} />
            <p className="mb-0 mt-5 text-center">
              <Link href={LINKS.findBooking} className="text-sm font-semibold underline">Already booked? Find your tickets</Link>
            </p>
          </section>
        </div>
      </section>
    </BrandPage>
  );
}

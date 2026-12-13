import Link from "next/link";
import type { ReactNode } from "react";
import { FlameLogo } from "@/components/landing/FlameLogo";
import { LINKS } from "@/components/landing/links";
import { CONTACT, EVENT } from "@/lib/event";

function FlameIcon({ width = 14, height = 18, fill = "#FF4520" }: { width?: number; height?: number; fill?: string }) {
  return (
    <svg aria-hidden="true" width={width} height={height} viewBox="0 0 14 18" fill={fill}>
      <path d="M7 0C9 4 13 6 13 11a6 6 0 0 1-12 0c0-3 2-4 3-7 1 2 1 3 2 4 1-3 0-5 1-8z" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

const strokeIcon = (d: string) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

const STEPS: { bg: string; fg: string; icon: ReactNode; k: string; title: string; body: string }[] = [
  {
    bg: "#F9A90B", fg: "#0B1020", k: "01 · THE SPARK", title: "We gather and pray",
    body: "The night opens in prayer. One small spark is all it takes.",
    icon: strokeIcon("M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"),
  },
  {
    bg: "#0A5470", fg: "#FDFBF4", k: "02 · THE WORD", title: "Scripture at the centre",
    body: "A message to stir up the gift of God in you.",
    icon: strokeIcon("M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2zM22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z"),
  },
  {
    bg: "#FF4520", fg: "#0B1020", k: "03 · THE FLAME", title: "Worship as one",
    body: "Live worship with Immanuel Henry, Cherry George Cherian & Unarv Band — a whole room singing together.",
    icon: <FlameIcon width={22} height={26} fill="currentColor" />,
  },
  {
    bg: "#0B1020", fg: "#F9A90B", k: "04 · CARRY IT HOME", title: "Keep it burning",
    body: "Leave with the fire still lit — at home, on campus, at work and in church.",
    icon: strokeIcon("M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"),
  },
];

const CAUSES: { accent: string; fg: string; title: ReactNode; body: string; points: string[] }[] = [
  {
    accent: "#FF4520", fg: "#0B1020", title: <><span className="o26-hiv">HIV</span> Awareness</>,
    body: "Accurate information and compassion, so that no one living with HIV faces stigma or discrimination.",
    points: ["Accurate awareness and prevention", "Early testing and responsible health-seeking", "Compassion, and an end to stigma and discrimination"],
  },
  {
    accent: "#F9A90B", fg: "#0B1020", title: "Prevention of Substance Use",
    body: "Encouraging young people to make informed, healthy choices and resist substance-related harm.",
    points: ["Informed and healthy choices", "Recognising the importance of early intervention", "Seeking support when it is needed"],
  },
  {
    accent: "#0A5470", fg: "#FDFBF4", title: "Prevention of Sexual Abuse",
    body: "Promoting personal dignity, consent and safeguarding in every home, church and community.",
    points: ["Personal dignity and consent", "Awareness of abuse, and safe environments", "Listening to and supporting survivors"],
  },
];

const PLAN = [
  {
    href: LINKS.lineup, bg: "#0B1020", fg: "#FDFBF4", kColor: "#F9A90B", k: "01 · LINE-UP", title: "Leading the evening",
    body: "Immanuel Henry, Cherry George Cherian & Unarv Band — worship and live music.", go: "See the line-up",
  },
  {
    href: LINKS.dates, bg: "#0A5470", fg: "#FDFBF4", kColor: "#F9A90B", k: "02 · KEY DATES", title: "Mark your calendar",
    body: "The night itself, the venue, gate time and entry fees.", go: "See key dates",
  },
  {
    href: LINKS.register, bg: "#F9A90B", fg: "#0B1020", kColor: "#0B1020", k: "03 · REGISTRATION", title: "Save your seat",
    body: "Your details, pay by UPI, and your tickets unlock once we confirm the payment.", go: "Register now",
  },
];

const FAQ = [
  { q: "Who is ONE·26 for?", a: "It's planned with young people in mind, and everyone is welcome — friends, families and first-timers.", open: true },
  { q: "Is there an entry fee?", a: "Yes. There are two passes: Regular at ₹300 and Silver at ₹500, which gets you front seating. You can mix them in one booking on the Register page." },
  {
    q: "How do I pay?",
    a: "By UPI: scan the QR on your booking page with any UPI app, then enter the 12-digit UTR number. Our team checks every payment by hand, usually within 24 hours, and your ticket QR appears on the booking page and in your email as soon as it's confirmed.",
  },
  { q: "Can I bring friends?", a: "Yes — add them when you register and we'll keep your seats together." },
];

export function RekindleSection() {
  return (
    <section id="rekindle">
      <div className="o26-wrap">
        <div className="o26-col" style={{ gap: 18 }}>
          <span className="o26-eyebrow"><FlameIcon />A music-led social awareness initiative</span>
          <h1 className="o26-h1 o26-ff-fredoka">What is <span className="o26-hot">Rekindle</span>?</h1>
          <p className="o26-theme o26-ff-fredoka">Lighting Minds. Changing Lives.</p>
          <p className="o26-lead">
            Rekindle is the ONE·26 Gospel Night, and it is more than a musical celebration. It is a community-driven
            initiative that uses music, faith, youth engagement and collective responsibility to address three critical
            challenges facing individuals, families and society: HIV, substance use and sexual abuse.
          </p>
          <p className="o26-lead">
            It brings together young people, families, church communities and the wider public for an evening of
            inspiring Gospel music with a meaningful social message.
          </p>
          <blockquote className="o26-quote o26-ff-fredoka">
            “For this reason I remind you to fan into flame the gift of God, which is in you through the laying on of my
            hands.”
            <cite className="o26-ff-poppins">2 TIMOTHY 1:6</cite>
          </blockquote>
          <div className="o26-ctas">
            <Link href={LINKS.register} className="o26-cta o26-ff-fredoka">Save my seat</Link>
            <Link href={LINKS.lineup} className="o26-cta-ghost">See the line-up</Link>
          </div>
        </div>
        <div className="o26-col" style={{ gap: 16 }}>
          <h2 className="o26-h-steps o26-ff-fredoka">How it&apos;s done</h2>
          <ol id="steps">
            {STEPS.map((s) => (
              <li key={s.k}>
                <span className="o26-step-ic" aria-hidden="true" style={{ background: s.bg, color: s.fg }}>{s.icon}</span>
                <div className="o26-step-body">
                  <span className="o26-step-k">{s.k}</span>
                  <span className="o26-step-t o26-ff-fredoka">{s.title}</span>
                  <span className="o26-step-d">{s.body}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/** The three social challenges the night raises awareness of. */
export function CauseSection() {
  return (
    <section id="cause" className="o26-wrap" aria-labelledby="cause-h">
      <div className="o26-cause-head">
        <span className="o26-eyebrow"><FlameIcon />Why we gather</span>
        <h2 id="cause-h" className="o26-h2 o26-ff-fredoka">Our initiative focuses on <span className="o26-hot">three things</span></h2>
      </div>
      <ol className="o26-cause">
        {CAUSES.map((c, i) => (
          <li key={c.accent}>
            <div className="o26-cause-n o26-ff-fredoka" aria-hidden="true">
              <span style={{ background: c.accent, color: c.fg }}>{i + 1}</span>
            </div>
            <div className="o26-cause-card">
              <h3 className="o26-ff-fredoka">{c.title}</h3>
              <p>{c.body}</p>
              <ul>
                {c.points.map((point) => <li key={point}>{point}</li>)}
              </ul>
            </div>
          </li>
        ))}
      </ol>
      <div className="o26-cause-foot">
        <p className="o26-cause-belief o26-ff-fredoka">
          Awareness should not remain confined to speeches and campaigns. It must reach hearts, influence decisions and{" "}
          <span>inspire action.</span>
        </p>
        <p>
          With Immanuel Henry, Cherry George Cherian and The Unarv Band, and with the blessings of Rt. Rev. Thomas Mar
          Timotheos Episcopa, we aspire to create a memorable platform where music becomes a medium for positive social
          transformation.
        </p>
      </div>
    </section>
  );
}

export function AboutSection() {
  return (
    <section id="about" className="o26-wrap">
      <div>
        <span className="o26-eyebrow"><FlameIcon />Every 26 January</span>
        <h2 className="o26-h-about o26-ff-fredoka">Not a show. <span className="o26-hot">An encounter.</span></h2>
      </div>
      <div>
        <p>
          ONE·26 is a yearly evening of worship, Scripture and live music, presented by the Christos Marthoma Yuvajana
          Sakhyam &amp; Young Family Fellowship. It&apos;s planned with the young people of our nation in mind — and
          everyone is welcome.
        </p>
        <p>
          “O sing unto the Lord a new song: sing unto the Lord, all the earth.” <span className="o26-ref">— Psalm 96:1</span>
        </p>
      </div>
    </section>
  );
}

export function PlanSection() {
  return (
    <section id="plan" className="o26-wrap">
      <div className="o26-plan-head">
        <h2 className="o26-h2 o26-ff-fredoka">Plan your night <span className="o26-hot">•</span></h2>
        <span className="o26-plan-sub">Everything has its own page.</span>
      </div>
      <div className="o26-plan">
        {PLAN.map((c) => {
          const body = (
            <>
              <span className="o26-plan-k" style={{ color: c.kColor }}>{c.k}</span>
              <span className="o26-plan-t o26-ff-fredoka">{c.title}</span>
              <span className="o26-plan-d">{c.body}</span>
              <span style={{ flexGrow: 1 }} />
              <span className="o26-plan-go">{c.go}<Arrow /></span>
            </>
          );
          const style = { background: c.bg, color: c.fg };
          return c.href.includes("#") ? (
            <a key={c.k} href={c.href} style={style}>{body}</a>
          ) : (
            <Link key={c.k} href={c.href} style={style}>{body}</Link>
          );
        })}
      </div>
    </section>
  );
}

export function FaqSection() {
  return (
    <section id="faq">
      <div className="o26-wrap">
        <div className="o26-faq-l">
          <h2 className="o26-h2 o26-ff-fredoka">Good to know <span className="o26-hot">•</span></h2>
          <div className="o26-map-wrap">
            <iframe
              className="o26-map"
              title={`Map of ${EVENT.place}`}
              src={`https://www.google.com/maps?q=${encodeURIComponent(EVENT.mapQuery)}&output=embed`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
            <p className="o26-map-addr"><strong>{EVENT.venue}</strong>{EVENT.address}</p>
            <a className="o26-map-link" href={EVENT.mapLink} target="_blank" rel="noopener noreferrer">
              Open in Google Maps
            </a>
          </div>
        </div>
        <div className="o26-faq-r">
          {FAQ.map((f) => (
            <details key={f.q} open={f.open}>
              <summary className="o26-ff-fredoka">{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingFooter() {
  return (
    <footer className="o26-footer">
      <div className="o26-wrap">
        <a href={LINKS.home} className="o26-ft-logo" aria-label="ONE·26 Rekindle — back to top">
          <span className="o26-ft-flame">
            <FlameLogo ignite={false} glow={false} small />
          </span>
          <span className="o26-ft-spark" aria-hidden="true" />
          <span className="o26-ft-spark" aria-hidden="true" />
          <span className="o26-ft-spark" aria-hidden="true" />
        </a>
        <div className="o26-foot-name">
          <span className="o26-foot-title o26-ff-fredoka">ONE·26</span>
          <span className="o26-foot-org">Christos Marthoma Yuvajana Sakhyam &amp; Young Family Fellowship</span>
        </div>
        <div className="o26-foot-rule" aria-hidden="true" />
        <div className="o26-foot-links">
          <a href={LINKS.home}>Home</a>
          <Link href={LINKS.lineup}>Line-up</Link>
          <Link href={LINKS.dates}>Key dates</Link>
          <Link href={LINKS.register}>Register</Link>
          <a href={LINKS.faq}>FAQ</a>
          <a href={CONTACT.instagram} target="_blank" rel="noopener noreferrer" aria-label={`Instagram ${CONTACT.instagramHandle} (opens in a new tab)`}>
            Instagram
          </a>
          <a href={`tel:${CONTACT.phone}`} aria-label={`Call us on ${CONTACT.phoneDisplay}`} title={CONTACT.phoneDisplay}>Contact number</a>
        </div>
      </div>
    </footer>
  );
}

import type { Metadata, Viewport } from "next";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { QuickBookButton } from "@/components/landing/QuickBookButton";
import { RevealFallback } from "@/components/landing/RevealFallback";
import { AboutSection, CauseSection, FaqSection, LandingFooter, PlanSection, RekindleSection } from "@/components/landing/Sections";
import { Stats } from "@/components/landing/Stats";
import { INTRO_SEEN_SCRIPT } from "@/components/landing/introSeen";
import { StoryIntro } from "@/components/landing/StoryIntro";
import { countSeats } from "@/server/seats/countSeats";

export const dynamic = "force-dynamic";

/** Midnight IST on the night itself; drives the "Days to go" count. */
const EVENT_DAY = new Date("2027-01-26T00:00:00+05:30").getTime();

function daysToGo(now: number = Date.now()): number {
  return Math.max(0, Math.ceil((EVENT_DAY - now) / 86400000));
}

export const metadata: Metadata = {
  title: { absolute: "ONE·26 Rekindle" },
  description:
    "ONE·26 Rekindle — a gospel night and social awareness initiative on HIV, substance use and sexual abuse. 26 January 2027, presented by the Christos Marthoma Yuvajana Sakhyam & Young Family Fellowship.",
};

export const viewport: Viewport = { themeColor: "#0B1020", viewportFit: "cover" };

export default async function Home() {
  // The landing page still renders if the database is unreachable; the seat stat just shows a dash.
  const seats = await countSeats().catch(() => null);
  const days = daysToGo();
  return (
    <div id="o26-root">
      {/* Before anything paints: a returning visitor skips the intro (see StoryIntro). */}
      <script dangerouslySetInnerHTML={{ __html: INTRO_SEEN_SCRIPT }} />
      <div className="o26-glass" aria-hidden="true" />
      <LandingHeader />
      <main>
        <StoryIntro />
        <RekindleSection />
        <CauseSection />
        <AboutSection />
        <Stats days={days} seats={seats} />
        <PlanSection />
        <FaqSection />
      </main>
      <LandingFooter />
      <QuickBookButton />
      <RevealFallback />
    </div>
  );
}

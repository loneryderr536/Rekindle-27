"use client";

import { useEffect, useState } from "react";
import { PartyPoppers } from "@/components/PartyPoppers";
import { LoadingScreen } from "@/components/landing/LoadingScreen";

const KEY = (code: string) => `o26-unlocked-${code}`;
/** Longest the loading screen stays up if the logo animation never reports it has settled. */
const LOADING_MAX_MS = 4000;
/** How long "Payment confirmed" shows before the logo is allowed to settle. */
const LOADING_MIN_MS = 1400;

type Phase = "idle" | "loading" | "party" | "done";

/**
 * The first time a guest sees their confirmed tickets on this device: the loading screen
 * ("Payment confirmed · Unlocking your tickets"), then it lifts to reveal the QR codes while party
 * poppers fire from both bottom corners. Shown once per booking per device (remembered in
 * localStorage); with reduced motion it is skipped.
 */
export function TicketUnlockCelebration({ publicCode }: { publicCode: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [settleNow, setSettleNow] = useState(false);

  useEffect(() => {
    let seen = true;
    try {
      seen = localStorage.getItem(KEY(publicCode)) !== null;
    } catch {
      seen = true; // storage blocked: no way to show it only once, so don't show it
    }
    if (seen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Remembered only once it really starts (an effect that is set up and torn down at once, as
    // React does in development, must not use up the one showing).
    const start = setTimeout(() => {
      try {
        localStorage.setItem(KEY(publicCode), String(Date.now()));
      } catch {
        // ignore
      }
      setPhase("loading");
    }, 0);
    const min = setTimeout(() => setSettleNow(true), LOADING_MIN_MS);
    const max = setTimeout(() => setPhase((p) => (p === "loading" ? "party" : p)), LOADING_MAX_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(min);
      clearTimeout(max);
    };
  }, [publicCode]);

  if (phase === "loading") {
    return (
      <div className="fixed inset-0 z-[80]">
        <LoadingScreen
          message="Payment confirmed"
          note="Unlocking your tickets"
          done={settleNow}
          onSettled={() => setPhase("party")}
        />
      </div>
    );
  }
  if (phase === "party") return <PartyPoppers onDone={() => setPhase("done")} />;
  return null;
}

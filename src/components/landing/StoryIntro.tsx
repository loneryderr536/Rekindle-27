"use client";

import gsap from "gsap";
import { useEffect, useRef, useState } from "react";
import { boyPlayer } from "@/components/landing/BoyAnimation";
import { BOY_DURATION } from "@/components/landing/boyEngine";
import { flameReveal } from "@/components/landing/FlameLogo";
import { StoryScene } from "@/components/landing/StoryScene";
import { INTRO_SEEN_KEY } from "@/components/landing/introSeen";

/** Story time at which the burning logo is in the header and the page underneath can be scrolled. */
const UNLOCK = 13.4;
/** The last story time: the music notes have finished drifting. */
const END = 15;
const IGNITE = 7.55;
/** Story time at which the boy starts rising; BoyAnimation runs on the story clock minus this (his snap lands on 7.0). */
const BOY_AT = 2.7;
/** The opening (presenters + title) waits here until the page has loaded, as a loading screen would. */
const WAIT_AT = 2.6;
/** Longest the opening waits for the page to load before the story goes on anyway. */
const WAIT_MAX_MS = 8000;
type Geo = { s: number; y0: number; ext: number; mobile: boolean };

/** Height of the logo's burn-in front (0 = not lit, 1 = fully alight), eased like the flame canvas. */
function revealAt(t: number): number {
  const x = Math.min(1, Math.max(0, (t - IGNITE) / 1.25));
  return x * x * (3 - 2 * x);
}

function buildTimeline({ s, y0, ext: E, mobile }: Geo): gsap.core.Timeline {
  const g = gsap;
  // Where the burning logo lands: the header's logo slot, top centre.
  const headH = 76, logoPx = 60;
  const logoWorldH = 587.96 * (1177 / 1237); // logo art inside the canvas box
  const k = logoPx / s / logoWorldH;
  const landY = y0 + (headH - logoPx) / 2 / s - 240; // 240 = logo art top in the scene

  g.set("#shake", { x: 0, y: 0 });
  g.set(["#o26-title", "#o26-tagline"], { y: 0 });
  g.set("#presenters", { opacity: 0, y: 16 });
  g.set("#title-main", { opacity: 0, scale: 0.9, transformOrigin: "50% 50%" });
  g.set("#scrollcue", { opacity: 0, y: 0 });
  g.set("#o26-day-disc", { clipPath: "circle(0vmax at 50% 52%)" });
  g.set("#o26-tex-cream", { opacity: 0 });
  g.set("#logoglow", { opacity: 0 });
  g.set("#firevid", { opacity: 0, scale: 0.12, transformOrigin: "550px 858px" });
  g.set("#logo", { opacity: 0, scale: 0.88, transformOrigin: "50% 85%" });
  g.set("#fire", { x: 0, y: 0, scale: 1, transformOrigin: "960px 240px" });
  g.set("#endtext", { opacity: 0, y: 40 });
  g.set(".note", { opacity: 0, y: 40, rotation: -8, transformOrigin: "50% 50%" });
  g.set("#o26-header", { autoAlpha: 0 });
  g.set(".o26-hl", { x: mobile ? 0 : 40, opacity: 0 });
  g.set(".o26-hr", { x: mobile ? 0 : -40, opacity: 0 });
  g.set("#o26-hlogo", { opacity: 0 });
  g.set("#o26-scrub", { autoAlpha: 1 });

  // force3D off: GSAP otherwise moves things with 3D transforms, which makes iPhone Safari give each moving box
  // (#fire, #firevid, #logo, #logoglow: 1000-1920 px boxes in the unscaled scene) its own GPU layer at full
  // scene size, not the shrunk size on screen. Those layers all appear at the ignition and crashed the tab,
  // which then reloaded straight past the intro.
  const tl = g.timeline({ paused: true, defaults: { ease: "power2.out", force3D: false } });
  // 1. Presenters, then the title
  tl.to("#presenters", { opacity: 1, y: 0, duration: 0.7 }, 0.15)
    .to("#title-main", { opacity: 1, scale: 1, duration: 1.1, ease: "back.out(1.6)" }, 0.6);
  // 2. Title lifts away as the boy rises into frame (the boy, his push-in, sparks, snap ring and flash are
  //    drawn by BoyAnimation, scrubbed from the same playhead at BOY_AT)
  tl.to(["#o26-title", "#o26-tagline"], { y: -700 - E, duration: 1.45, ease: "sine.inOut" }, 2.7);
  // 3. SNAP at 7.0: the stars shake and daylight spreads out from the fingertips
  tl.to("#o26-day-disc", { clipPath: "circle(130vmax at 50% 52%)", duration: 1.9, ease: "power2.inOut" }, 7.35)
    .to("#o26-tex-cream", { opacity: 1, duration: 1.0, ease: "power1.inOut" }, 8.3)
    .to("#shake", { x: 6, y: -4, duration: 0.04, ease: "none" }, 7.02)
    .to("#shake", { x: -6, y: 3, duration: 0.05, ease: "none" }, 7.06)
    .to("#shake", { x: 3, y: -2, duration: 0.05, ease: "none" }, 7.11)
    .to("#shake", { x: 0, y: 0, duration: 0.06, ease: "none" }, 7.16);
  // 5. Ignition: the fire footage bursts from the fingertips and the logo grows out of it
  tl.to("#firevid", { opacity: 1, duration: 0.12, ease: "none" }, 7.45)
    .to("#firevid", { scale: 1, duration: 0.7, ease: "power3.out" }, 7.45)
    .set("#logo", { opacity: 1 }, IGNITE)
    .to("#logo", { scale: 1, duration: 1.3, ease: "power2.out" }, IGNITE)
    .to("#logoglow", { opacity: 0.95, duration: 0.9, ease: "power1.out" }, 7.55)
    .to("#logoglow", { opacity: 0.6, duration: 0.18, ease: "sine.inOut", yoyo: true, repeat: 5 }, 8.8)
    .to("#logo", { scale: 1.015, duration: 0.3, ease: "sine.inOut", yoyo: true, repeat: 3 }, 8.85)
    .to("#firevid", { opacity: 0, duration: 0.7, ease: "power1.inOut" }, 8.6);
  // 6. The boy has faded with the night; the flaming logo is left alone on the cream
  tl.to("#logoglow", { opacity: 0, duration: 0.9, ease: "power1.out" }, 10.2)
    .to("#o26-scrub", { autoAlpha: 0, duration: 0.4 }, 11.6);
  // 7. The logo rises into the header, the menu opens out on both sides
  tl.to("#fire", { y: landY, scale: k, duration: 1.2, ease: "power3.inOut" }, 11.6)
    .to("#endtext", { opacity: 1, y: 0, duration: 0.9 }, 12.3)
    .to("#o26-header", { autoAlpha: 1, duration: 0.45 }, 12.55)
    .to("#o26-hlogo", { opacity: 1, duration: 0.2, ease: "none" }, 12.8)
    .to("#logo", { opacity: 0, duration: 0.2, ease: "none" }, 12.85)
    .to(".o26-hl", { x: 0, opacity: 1, duration: 0.6 }, 12.85)
    .to(".o26-hr", { x: 0, opacity: 1, duration: 0.6 }, 12.85);
  g.utils.toArray<Element>(".note").forEach((n, i) => {
    const t0 = 12.0 + i * 0.16;
    tl.to(n, { opacity: 1, y: -170, rotation: 8, duration: 1.4, ease: "power1.out" }, t0)
      .to(n, { y: -260, opacity: 0.75, rotation: -4, duration: 15 - t0 - 1.4, ease: "sine.inOut" }, t0 + 1.4);
  });
  // Empty step that only stretches the timeline to END. It skips the defaults above: force3D means nothing on a
  // plain object, and GSAP logs a warning for it on every rebuild.
  tl.set({}, { inherit: false }, END);
  return tl;
}

/**
 * The Rekindle story as the landing page's opening and loading screen: the first time someone opens the site in a
 * browser session (tab) it plays by itself, full screen, like a short film (the page can't be scrolled until the
 * logo is in the header; Skip jumps there). The opening title holds until the page has finished loading. It ends on
 * the home screen: the burning logo in the header over the cream day, "One for Christ / the Nation / the Youth".
 * After that one showing (remembered in sessionStorage until the tab is closed), and with reduced motion, the page
 * opens straight on that last frame.
 */
export function StoryIntro() {
  const sectionRef = useRef<HTMLElement>(null);
  const [playing, setPlaying] = useState(false);
  const skipRef = useRef<() => void>(() => {});

  useEffect(() => {
    const section = sectionRef.current;
    const root = section?.closest<HTMLElement>("#o26-root");
    if (!section || !root) return;
    const html = document.documentElement;
    const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
    const stage = $<HTMLDivElement>("#o26-stage");
    const world = $<HTMLDivElement>("#o26-world");
    const vid = $<HTMLVideoElement>("#v-fire");
    const img = $<HTMLImageElement>("#i-fire");
    const fill = $<HTMLDivElement>("#o26-scrub-fill");
    const boyCanvas = $<HTMLCanvasElement>("#o26-boy");
    const endK = $<SVGTextElement>("#o26-endtext-k");
    const endT = $<SVGTextElement>("#o26-endtext-t");
    const endT2 = $<SVGTextElement>("#o26-endtext-t2");
    const endU = $<SVGTextElement>("#o26-endtext-u");

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let seen = true;
    try {
      seen = sessionStorage.getItem(INTRO_SEEN_KEY) !== null;
    } catch {
      seen = true; // storage blocked: no way to play it only once, so don't play it
    }
    const play = !seen && !reduce;

    // Safari / iOS can't show transparent WebM, so they get the animated WebP flame instead.
    const ua = navigator.userAgent;
    const webmOk = vid.canPlayType('video/webm; codecs="vp9"');
    const useImg = /iPhone|iPad|iPod/.test(ua) || (/Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox|OPR/.test(ua)) || !webmOk;
    if (useImg) {
      vid.style.display = "none";
      img.style.display = "block";
    } else {
      vid.muted = true;
    }

    const ctx = gsap.context(() => {}, root);
    let tl: gsap.core.Timeline | null = null;
    let layoutKey = "";
    let t = play ? 0 : END;
    let last = 0;
    let fireOn = false;
    let unlocked = !play;
    let raf = 0;
    let started = false;
    const t0 = performance.now();
    let loaded = document.readyState === "complete";
    const onLoad = () => {
      loaded = true;
    };
    window.addEventListener("load", onLoad);

    // Draw the whole scene at story time `time`.
    const render = (time: number) => {
      if (tl && Math.abs(tl.time() - time) > 0.0004) tl.time(time);
      fill.style.width = `${(Math.min(1, time / UNLOCK) * 100).toFixed(2)}%`;
      boyPlayer.current?.seek(Math.min(BOY_DURATION, Math.max(0, time - BOY_AT)));
      // The logo burns in from the bottom, following the playhead (the flame canvas draws the front itself).
      flameReveal.value = revealAt(time);

      // The real fire footage plays while it is on screen.
      const nowOn = time >= 7.4 && time < 9.4;
      if (nowOn && !fireOn) {
        if (useImg) {
          // Restart the animated WebP from its first frame.
          const src = img.getAttribute("src") ?? "";
          img.setAttribute("src", "");
          img.setAttribute("src", src);
        } else {
          try {
            vid.currentTime = Math.max(0, time - 7.45);
          } catch {
            // Not seekable yet; it plays from the start instead.
          }
          vid.play().catch(() => {});
        }
      } else if (!nowOn && fireOn && !useImg) {
        vid.pause();
      }
      fireOn = nowOn;
    };

    // Fit the 1920×1080 scene to any screen: wide screens see the full frame,
    // phones see a taller, narrower window centred on the story.
    const layout = (force: boolean) => {
      const w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h) return;
      const a = w / h;
      const W = Math.max(1100, 1080 * a);
      const H = W / a;
      const x0 = 960 - W / 2, y0 = 540 - H / 2;
      const s = w / W;
      world.style.transform = `scale(${s}) translate(${-x0}px, ${-y0}px)`;
      // The boy's canvas covers exactly the visible window of the scene, so he fits like everything else.
      boyCanvas.style.left = `${x0}px`;
      boyCanvas.style.top = `${y0}px`;
      boyCanvas.style.width = `${W}px`;
      boyCanvas.style.height = `${H}px`;
      boyPlayer.current?.setExtra(Math.max(0, (H - 1080) / 2));
      boyPlayer.current?.setMobile(w <= 640);
      const narrow = W < 1300;
      endK.setAttribute("font-size", narrow ? "30" : "24");
      endK.setAttribute("letter-spacing", narrow ? "6" : "10");
      endT.setAttribute("font-size", narrow ? "84" : "64");
      endT2.setAttribute("font-size", narrow ? "84" : "64");
      endU.setAttribute("font-size", narrow ? "84" : "64");
      const key = `${w}x${h}`;
      if (force || key !== layoutKey) {
        layoutKey = key;
        tl?.kill();
        ctx.add(() => {
          tl = buildTimeline({ s, y0, ext: Math.max(0, (H - 1080) / 2), mobile: w <= 768 });
        });
        tl!.time(0);
        tl!.time(t);
        if (!raf) render(t); // not playing: redraw the still frame at the new size
      }
    };

    const unlock = () => {
      if (unlocked) return;
      unlocked = true;
      html.classList.remove("o26-intro-playing");
      setPlaying(false);
    };

    const finish = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      t = END;
      render(END);
      if (!useImg) vid.pause();
      unlock();
    };

    const loop = () => {
      const now = performance.now();
      raf = requestAnimationFrame(loop);
      // Capped so a stall (a slow phone frame, first decode of the fire, the tab in the background) slows the
      // story for a moment instead of skipping part of it.
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      // The opening holds on the title until the page (pictures, fire footage) has loaded.
      const waiting = t >= WAIT_AT && !loaded && now - t0 < WAIT_MAX_MS;
      if (!waiting) t = Math.min(END, t + dt);
      render(t);
      if (t >= UNLOCK) unlock();
      if (t >= END) finish();
    };

    layout(true);

    // Re-fit when the stage actually resizes (window resize, phone toolbar, scrollbar appearing).
    const resizeObserver = new ResizeObserver(() => layout(false));
    resizeObserver.observe(stage);

    // Started from a timer, so a setup that React tears straight down again (development) doesn't use up
    // the one showing.
    const start = setTimeout(() => {
      started = true;
      if (play) {
        try {
          sessionStorage.setItem(INTRO_SEEN_KEY, String(Date.now()));
        } catch {
          // ignore
        }
        if ("scrollRestoration" in history) history.scrollRestoration = "manual";
        window.scrollTo(0, 0);
        html.classList.add("o26-intro-playing");
        setPlaying(true);
        skipRef.current = finish;
        raf = requestAnimationFrame(loop);
      } else {
        render(END);
      }
      stage.classList.add("o26-ready");
    }, 0);

    return () => {
      clearTimeout(start);
      cancelAnimationFrame(raf);
      raf = 0;
      resizeObserver.disconnect();
      window.removeEventListener("load", onLoad);
      vid.pause();
      if (started) html.classList.remove("o26-intro-playing");
      ctx.revert();
    };
  }, []);

  return (
    <section id="o26-story" ref={sectionRef} aria-label="ONE·26 Rekindle — the story">
      <div id="o26-stage">
        <div id="o26-tex-navy" className="o26-tex o26-tex-navy" aria-hidden="true" />
        <div id="o26-day" aria-hidden="true">
          <div id="o26-day-disc" />
          <div id="o26-tex-cream" className="o26-tex o26-tex-cream" />
        </div>
        <StoryScene />
        {playing && (
          <button type="button" className="o26-skip o26-ff-fredoka" onClick={() => skipRef.current()}>
            Skip intro
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 5l8 7-8 7M14 5l6 7-6 7" />
            </svg>
          </button>
        )}
        <div id="o26-scrub" aria-hidden="true">
          <div id="o26-scrub-fill" />
        </div>
      </div>
    </section>
  );
}

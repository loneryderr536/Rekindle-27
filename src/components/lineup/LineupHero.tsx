"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { EVENT } from "@/lib/event";

type Artist = {
  name: string;
  role: string;
  /** One line under the name on the front of the card. */
  blurb: string;
  /** Longer text on the back of the card. */
  bio: string;
  /** Role pill colours on the front of the card. */
  pill: { background: string; color: string };
  /** Photo in public/, shown across the top of the card and on its back; null shows a placeholder. */
  photo: string | null;
  photoAlt: string;
  /** CSS object-position that keeps the face in frame when the photo is cropped. */
  photoPosition: string;
};

const ARTISTS: Artist[] = [
  {
    name: "Immanuel Henry",
    role: "SINGER",
    blurb: "Idea Star Singer finalist turned full-time voice of Malayalam gospel.",
    bio: "Trained in Carnatic music from the age of five, Immanuel was second runner-up on Asianet's Idea Star Singer, Season 5, then chose to sing only Christian music. A singer, mix engineer and record producer from Kerala, he serves in music ministry with his wife, the singer Sruthy Joy.",
    pill: { background: "#F9A90B", color: "#0B1020" },
    photo: "/lineup/immanuel.webp",
    photoAlt: "Immanuel Henry singing into a microphone",
    photoPosition: "50% 35%",
  },
  {
    name: "Cherry George Cherian",
    role: "SINGER",
    blurb: "Malayalam gospel singer behind the album Nin Naamam.",
    bio: "Cherry sings and arranges Malayalam and English gospel music. Best known for the album Nin Naamam and the singles Kalvari Kunnil and Karunamayanae, Cherry often records with family and also teaches the Bible verse by verse online.",
    pill: { background: "#FF7A2E", color: "#0B1020" },
    photo: "/lineup/cherry.webp",
    photoAlt: "Cherry George Cherian singing on stage with an acoustic guitar",
    photoPosition: "50% 30%",
  },
  {
    name: "Unarv Band",
    role: "LIVE BAND",
    blurb: "Unarv means revival: live gospel music that unites generations.",
    bio: "Unarv is the Malayalam word for revival, and that is the band's heart: bringing denominations and generations together to celebrate their unity in Christ. They bring the full live-band sound to the night.",
    pill: { background: "#FDFBF4", color: "#0B1020" },
    photo: "/lineup/unarv-band.webp",
    photoAlt: "Unarv Band members performing on stage under blue lights",
    photoPosition: "50% 40%",
  },
];

const EASE = "cubic-bezier(.2,.7,.2,1)";
const AUTOPLAY_MS = 5200;

type State = { i: number; dir: 1 | -1; prep: number; prepSide: "left" | "right"; flipped: boolean };

/** Where one card's art and text sit: centre when current, parked to a side when not. */
function slide(k: number, s: State): { art: CSSProperties; text: CSSProperties; hidden: boolean } {
  const on = `transform .65s ${EASE}, opacity .45s ease, filter .5s ease`;
  const side = (dir: 1 | -1 | "left" | "right"): CSSProperties => {
    const left = dir === -1 || dir === "left";
    return { transform: `translateX(${left ? "-62%" : "62%"}) scale(.94)`, opacity: 0, filter: "blur(10px)", pointerEvents: "none" };
  };
  const hiddenText: CSSProperties = { opacity: 0, transform: "translateY(10px)", pointerEvents: "none" };
  if (k === s.prep) {
    return { art: { transition: "none", ...side(s.prepSide) }, text: { transition: "none", ...hiddenText }, hidden: true };
  }
  if (k === s.i) {
    return {
      art: { transition: on, transform: "translateX(0) scale(1)", opacity: 1, filter: "blur(0px)" },
      text: { transition: `opacity .45s ease .18s, transform .55s ${EASE} .18s`, opacity: 1, transform: "translateY(0)" },
      hidden: false,
    };
  }
  return { art: { transition: on, ...side(s.dir > 0 ? "left" : "right") }, text: { transition: "opacity .25s ease", ...hiddenText }, hidden: true };
}

const FLIP_ICON = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5" />
  </svg>
);

const flipBtn: CSSProperties = {
  position: "absolute", top: 14, right: 14, height: 40, padding: "0 14px 0 12px", borderRadius: 20,
  border: "1px solid rgba(253, 251, 244, 0.35)", background: "rgba(11, 16, 32, 0.55)", color: "#FDFBF4",
  display: "flex", alignItems: "center", gap: 6, font: "inherit", fontSize: 13, fontWeight: 600, cursor: "pointer",
};
const arrowBtn: CSSProperties = {
  flexShrink: 0, width: 52, height: 52, border: 0, borderRadius: 26, background: "transparent", color: "#F9A90B",
  display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0,
};
const face: CSSProperties = {
  position: "absolute", inset: 0, borderRadius: 28, overflow: "hidden", backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden",
  border: "1.5px solid rgba(253, 251, 244, 0.38)", boxShadow: "0 0 0 6px rgba(249, 169, 11, 0.07), 0 34px 70px rgba(0, 0, 0, 0.5)",
};
const textBox: CSSProperties = {
  position: "absolute", left: 26, right: 26, bottom: 26, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 8,
};
const nameStyle: CSSProperties = { margin: 0, fontWeight: 600, fontSize: "clamp(28px, 3vw, 36px)", lineHeight: 1.05 };
const pill: CSSProperties = { fontSize: 11, fontWeight: 600, letterSpacing: 1.5, padding: "5px 11px", borderRadius: 8 };
const art: CSSProperties = { position: "absolute", left: 0, top: 0, width: "100%", height: "61%" };

/** Stand-in for a performer whose photo has not arrived yet. */
function PhotoPlaceholder({ name }: { name: string }) {
  return (
    <div role="img" aria-label={`Photo of ${name} coming soon`} style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, background: "radial-gradient(circle at 50% 45%, #1A8AA8 0%, #0A5470 45%, #10243F 100%)", color: "rgba(253, 251, 244, 0.75)", fontSize: 13, fontWeight: 600 }}>
      <svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="6" width="18" height="14" rx="3" /><circle cx="12" cy="13" r="3.5" /><path d="M8 6l1.5-2h5L16 6" />
      </svg>
      Photo coming soon
    </div>
  );
}

/** The photo itself (or its placeholder), filling whatever box it is put in. */
function Photo({ artist, sizes }: { artist: Artist; sizes: string }) {
  if (!artist.photo) return <PhotoPlaceholder name={artist.name} />;
  return <Image src={artist.photo} alt={artist.photoAlt} fill sizes={sizes} style={{ objectFit: "cover", objectPosition: artist.photoPosition }} />;
}

/** The performer's photo across the top of the card, fading into the card colour behind the name. */
function ArtistPhoto({ artist }: { artist: Artist }) {
  return (
    <div style={art}>
      <Photo artist={artist} sizes="(max-width: 600px) 80vw, 440px" />
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(20, 27, 51, 0) 50%, rgba(14, 52, 84, 0.85) 88%, #0E3858 100%)" }} />
    </div>
  );
}

/** The Line-up hero: the heading with a tab per performer, and their swipeable cards (each flips to show pictures). */
export function LineupHero() {
  const [s, setS] = useState<State>({ i: 0, dir: 1, prep: -1, prepSide: "right", flipped: false });
  const iRef = useRef(0);
  const raf = useRef<[number, number]>([0, 0]);
  const hover = useRef(false);
  const touched = useRef(false);
  const down = useRef<{ x: number; y: number } | null>(null);
  const n = ARTISTS.length;
  const cur = ARTISTS[s.i];

  useEffect(() => {
    iRef.current = s.i;
  }, [s.i]);

  // Park the incoming card on the side it enters from, then slide it in on the next frame.
  const go = useCallback(
    (d: number, to?: number) => {
      const from = iRef.current;
      const next = typeof to === "number" ? to : (from + d + n) % n;
      if (next === from) return;
      const dir: 1 | -1 = typeof to === "number" ? (to > from ? 1 : -1) : d > 0 ? 1 : -1;
      setS((p) => ({ ...p, prep: next, prepSide: dir > 0 ? "right" : "left", flipped: false }));
      raf.current[0] = requestAnimationFrame(() => {
        raf.current[1] = requestAnimationFrame(() => setS((p) => ({ ...p, i: next, dir, prep: -1 })));
      });
    },
    [n],
  );

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || s.flipped) return;
    const timer = setInterval(() => {
      if (hover.current || touched.current || document.hidden) return;
      go(1);
    }, AUTOPLAY_MS);
    const frames = raf.current;
    return () => {
      clearInterval(timer);
      frames.forEach(cancelAnimationFrame);
    };
  }, [go, s.flipped]);

  const flip = () => {
    touched.current = true;
    setS((p) => ({ ...p, flipped: !p.flipped }));
  };
  const step = (d: number) => {
    touched.current = true;
    go(d);
  };

  function onUp(e: PointerEvent<HTMLDivElement>) {
    const start = down.current;
    if (!start) return;
    down.current = null;
    if ((e.target as Element).closest("button")) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    touched.current = true;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) setS((p) => ({ ...p, flipped: !p.flipped }));
  }

  const slides = ARTISTS.map((_, k) => slide(k, s));

  return (
    <>
    <div style={{ flex: "1 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
      <span className="p-in p-d1 p-eyebrow">ONE·26 · 26 January 2027</span>
      <h1 className="p-in p-d2 p-h1 o26-ff-fredoka" style={{ fontSize: "clamp(44px, 6.4vw, 84px)" }}>
        Leading the evening <span style={{ color: "#F9A90B" }}>•</span>
      </h1>
      <p className="p-in p-d3 p-lead" style={{ maxWidth: 520 }}>
        A night of worship and live music. Come ready to sing — this isn&apos;t a concert to watch, it&apos;s worship to join.
      </p>
      <span className="p-in p-d3" style={{ fontSize: 15, color: "#C9CCD8" }}>Worship &amp; live music · {EVENT.gatesOpen}</span>
      <div className="p-in p-d4" role="tablist" aria-label="Choose who to see" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 10 }}>
        {ARTISTS.map((a, k) => (
          <button
            key={a.name}
            type="button"
            role="tab"
            aria-selected={k === s.i}
            onClick={() => {
              touched.current = true;
              go(0, k);
            }}
            style={{
              height: 46, padding: "0 20px", borderRadius: 23, font: "inherit", fontSize: 15, fontWeight: 600, cursor: "pointer",
              ...(k === s.i
                ? { background: "#F9A90B", color: "#0B1020", border: "1.5px solid #F9A90B" }
                : { background: "transparent", color: "#FDFBF4", border: "1.5px solid rgba(253, 251, 244, 0.4)" }),
            }}
          >
            {a.name}
          </button>
        ))}
      </div>
    </div>
    <div style={{ flex: "1 1 460px", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }} className="p-in p-d4">
      <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", gap: "clamp(6px, 2vw, 22px)", width: "100%" }}>
        <button type="button" className="ln-arrow ln-prev" aria-label="Previous" onClick={() => step(-1)} style={arrowBtn}>
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><path d="M17 4L6 12l11 8z" /></svg>
        </button>
        <div
          className="ln-stage"
          onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={onUp}
          onPointerEnter={() => { hover.current = true; }}
          onPointerLeave={() => { hover.current = false; }}
          style={{ position: "relative", width: "min(440px, calc(100vw - 150px))", aspectRatio: "5 / 7", perspective: 1400, touchAction: "pan-y", cursor: "grab", userSelect: "none" }}
        >
          <div className="ln-flip" style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", transition: `transform 0.8s ${EASE}`, transform: s.flipped ? "rotateY(180deg)" : "rotateY(0deg)" }}>
            <div style={{ ...face, background: "linear-gradient(172deg, #141B33 0%, #10243F 42%, #0A5470 100%)", color: "#FDFBF4", boxShadow: `${face.boxShadow}, inset 0 1px 0 rgba(255, 255, 255, 0.14)` }}>
              <div aria-hidden="true" style={{ position: "absolute", right: -40, top: -40, width: 180, height: 180, borderRadius: "50%", background: "radial-gradient(circle, rgba(253, 251, 244, 0.16), rgba(253, 251, 244, 0) 70%)" }} />
              {ARTISTS.map((a, k) => (
                <div key={a.name} aria-hidden={slides[k].hidden} style={{ position: "absolute", inset: 0, ...slides[k].art }}><ArtistPhoto artist={a} /></div>
              ))}
              <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "42%" }}>
                {ARTISTS.map((a, k) => (
                  <div key={a.name} aria-hidden={slides[k].hidden} style={{ ...textBox, ...slides[k].text }}>
                    <span style={{ ...pill, ...a.pill }}>{a.role}</span>
                    <h2 className="o26-ff-fredoka" style={nameStyle}>{a.name}</h2>
                    <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#E6E3DA" }}>{a.blurb}</p>
                  </div>
                ))}
              </div>
              <button type="button" className="ln-flipbtn" aria-label="Flip card to see pictures" onClick={flip} style={{ ...flipBtn, zIndex: 3 }}>
                {FLIP_ICON}Pictures
              </button>
            </div>
            <div
              style={{
                ...face, transform: "rotateY(180deg)", background: "linear-gradient(172deg, #0A5470 0%, #10243F 55%, #141B33 100%)", color: "#FDFBF4",
                padding: 24, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 14,
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingRight: 96 }}>
                <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.5, color: "#F9A90B" }}>{cur.role}</span>
                <span className="o26-ff-fredoka" style={{ fontWeight: 600, fontSize: 28, lineHeight: 1.05 }}>{cur.name}</span>
              </div>
              <div style={{ position: "relative", flexGrow: 1, minHeight: 0, borderRadius: 18, overflow: "hidden", background: "#0B1020" }}>
                <Photo artist={cur} sizes="(max-width: 600px) 80vw, 400px" />
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "#E6E3DA" }}>{cur.bio}</p>
              <button type="button" className="ln-flipbtn" aria-label="Flip card back" onClick={flip} style={flipBtn}>
                {FLIP_ICON}Back
              </button>
            </div>
          </div>
        </div>
        <button type="button" className="ln-arrow ln-next" aria-label="Next" onClick={() => step(1)} style={arrowBtn}>
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><path d="M7 4l11 8-11 8z" /></svg>
        </button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {ARTISTS.map((a, k) => (
          <span
            key={a.name}
            aria-hidden="true"
            style={{
              display: "block", height: 8, borderRadius: 4, transition: "width .4s, background .4s",
              ...(k === s.i ? { width: 28, background: "#F9A90B" } : { width: 8, background: "rgba(253, 251, 244, 0.35)" }),
            }}
          />
        ))}
      </div>
      <span aria-live="polite" style={{ fontSize: 13, color: "#C9CCD8", textAlign: "center" }}>
        {s.i + 1} of {n} — {cur.name} · Swipe or use the arrows · Tap the card to see pictures
      </span>
    </div>
    </>
  );
}
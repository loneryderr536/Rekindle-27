"use client";

import { useEffect, useRef } from "react";

type Props = {
  className?: string;
  /** Particles per 10,000 px² of canvas. */
  density?: number;
};

/** The site's flame palette (mostly oranges, a little teal), as on the logo and the flame ticket. */
const BRAND = ["#FF4520", "#FF7A2E", "#F9A90B", "#FF7A2E", "#B8320F", "#F9A90B", "#FF4520", "#1A8AA8"];
/** How much of each trail fades per frame (higher = shorter trails). */
const TRAIL_FADE = 0.09;

/**
 * Fine grains in the brand oranges drifting along a slowly turning flow field, with a little random
 * jitter: the "payment is being checked" stand-in for the gate QR. The canvas is transparent (only the
 * grains and their short fading trails are drawn), so whatever sits behind it, a blurred plain panel,
 * shows through. Pauses while off screen; with reduced motion it paints one still frame.
 */
export function ParticleFlow({ className, density = 14 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let w = 0;
    let h = 0;
    type P = { x: number; y: number; life: number; max: number; color: string; speed: number };
    let ps: P[] = [];

    const color = () => BRAND[Math.floor(Math.random() * BRAND.length)];
    const spawn = (p?: P): P => {
      const q = p ?? ({} as P);
      q.x = Math.random() * w;
      q.y = Math.random() * h;
      q.life = 0;
      q.max = 80 + Math.random() * 160;
      q.color = color();
      q.speed = 0.35 + Math.random() * 0.9;
      return q;
    };

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const n = Math.round(((w * h) / 10000) * density * 10);
      ps = Array.from({ length: Math.min(n, 4000) }, () => spawn());
    };

    // A cheap smooth "noise": a few rotated sine waves that drift over time.
    const angle = (x: number, y: number, t: number) => {
      const s = 0.011;
      return (
        Math.sin(x * s + t * 0.45) * 1.6 +
        Math.cos(y * s * 1.3 - t * 0.35) * 1.6 +
        Math.sin((x + y) * s * 0.6 + t * 0.25) * 1.2 +
        Math.cos((x - y) * s * 0.9 - t * 0.2)
      );
    };

    let t = Math.random() * 100;
    const step = () => {
      t += 0.012;
      // Fade what is already drawn toward transparent (not toward a colour), leaving short trails.
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = `rgba(0, 0, 0, ${TRAIL_FADE})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.85;
      for (const p of ps) {
        const a = angle(p.x, p.y, t) + (Math.random() - 0.5) * 0.9;
        const nx = p.x + Math.cos(a) * p.speed;
        // A gentle upward drift, like rising embers.
        const ny = p.y + Math.sin(a) * p.speed - 0.25;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        p.x = nx;
        p.y = ny;
        p.life += 1;
        if (p.life > p.max || p.x < -5 || p.x > w + 5 || p.y < -5 || p.y > h + 5) spawn(p);
      }
      ctx.globalAlpha = 1;
    };

    resize();
    if (still) {
      for (let i = 0; i < 90; i++) step();
      return;
    }

    let raf = 0;
    let visible = true;
    const loop = () => {
      step();
      raf = requestAnimationFrame(loop);
    };
    const io = new IntersectionObserver(([e]) => {
      const now = e.isIntersecting;
      if (now && !visible) raf = requestAnimationFrame(loop);
      if (!now) cancelAnimationFrame(raf);
      visible = now;
    });
    io.observe(canvas);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
    };
  }, [density]);

  return <canvas ref={ref} aria-hidden="true" className={className} style={{ display: "block", width: "100%", height: "100%" }} />;
}

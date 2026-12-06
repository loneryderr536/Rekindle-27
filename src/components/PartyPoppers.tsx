"use client";

import { useEffect, useRef } from "react";

const COLORS = ["#F9A90B", "#FF4520", "#1A8AA8", "#FDFBF4", "#C084FC", "#F472B6", "#34D399", "#E5E7EB", "#0B1020"];
const GRAVITY = 0.16;
const DRAG = 0.985;
const DURATION_MS = 5200;

type Bit = {
  x: number; y: number; vx: number; vy: number; rot: number; vr: number;
  w: number; h: number; color: string; wobble: number; shape: "rect" | "dot" | "strip";
};

/**
 * Two party-popper cones in the bottom corners that fire confetti up and in toward the middle (after
 * a confetti-cannon reference), with a second smaller pop. A fixed, click-through canvas over the
 * page; calls onDone when the last bit has fallen away. Not rendered for reduced motion.
 */
export function PartyPoppers({ onDone }: { onDone?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const scale = Math.min(1, Math.max(0.6, w / 1200));
    const cone = 70 * scale;
    // Each popper sits in a bottom corner and points up and in, ~58° above the horizon.
    const poppers = [
      { x: cone * 0.8, y: h - cone * 0.55, dir: -1.01, recoil: 0 },
      { x: w - cone * 0.8, y: h - cone * 0.55, dir: -Math.PI + 1.01, recoil: 0 },
    ];
    const bits: Bit[] = [];
    const fire = (count: number, power: number) => {
      for (const p of poppers) {
        p.recoil = 1;
        const mouthX = p.x + Math.cos(p.dir) * cone * 0.9;
        const mouthY = p.y + Math.sin(p.dir) * cone * 0.9;
        for (let i = 0; i < count; i++) {
          const a = p.dir + (Math.random() - 0.5) * 0.75;
          const v = (9 + Math.random() * 11) * power * Math.max(0.75, h / 900);
          const r = Math.random();
          bits.push({
            x: mouthX, y: mouthY, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
            rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
            w: 5 + Math.random() * 6, h: 8 + Math.random() * 8,
            color: COLORS[Math.floor(Math.random() * COLORS.length)],
            wobble: Math.random() * Math.PI * 2,
            shape: r < 0.6 ? "rect" : r < 0.85 ? "dot" : "strip",
          });
        }
      }
    };

    const drawCone = (p: (typeof poppers)[number]) => {
      ctx.save();
      const back = p.recoil * 10 * scale;
      ctx.translate(p.x - Math.cos(p.dir) * back, p.y - Math.sin(p.dir) * back);
      ctx.rotate(p.dir);
      // Cone body: narrow at the tail (left), open at the mouth (right).
      const g = ctx.createLinearGradient(0, -cone * 0.45, 0, cone * 0.45);
      g.addColorStop(0, "#3a3f4d");
      g.addColorStop(0.5, "#11141c");
      g.addColorStop(1, "#05070b");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-cone * 0.15, -cone * 0.08);
      ctx.lineTo(cone * 0.9, -cone * 0.42);
      ctx.quadraticCurveTo(cone * 1.02, 0, cone * 0.9, cone * 0.42);
      ctx.lineTo(-cone * 0.15, cone * 0.08);
      ctx.closePath();
      ctx.fill();
      // Gold stripes and rim, so it reads as a popper on a dark page.
      ctx.strokeStyle = "#F9A90B";
      ctx.lineWidth = 2.5 * scale;
      for (const f of [0.3, 0.55]) {
        ctx.beginPath();
        ctx.moveTo(cone * f, -cone * (0.08 + 0.34 * ((f + 0.15) / 1.05)));
        ctx.lineTo(cone * f, cone * (0.08 + 0.34 * ((f + 0.15) / 1.05)));
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(cone * 0.92, 0, cone * 0.1, cone * 0.42, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "#FDFBF4";
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
      ctx.restore();
      p.recoil *= 0.88;
    };

    const start = performance.now();
    let second = false;
    let raf = 0;
    fire(Math.round(150 * scale + 40), 1);
    const loop = (now: number) => {
      const elapsed = now - start;
      if (!second && elapsed > 650) {
        second = true;
        fire(Math.round(70 * scale + 20), 0.85);
      }
      ctx.clearRect(0, 0, w, h);
      const fade = elapsed > DURATION_MS - 900 ? Math.max(0, (DURATION_MS - elapsed) / 900) : 1;
      ctx.globalAlpha = fade;
      for (const b of bits) {
        b.vx *= DRAG;
        b.vy = b.vy * DRAG + GRAVITY;
        b.x += b.vx + Math.sin(b.wobble) * 0.6;
        b.y += b.vy;
        b.rot += b.vr;
        b.wobble += 0.12;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.rot);
        ctx.fillStyle = b.color;
        if (b.shape === "dot") {
          ctx.beginPath();
          ctx.arc(0, 0, b.w * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Flutter: squash one axis as the piece turns over.
          const sy = Math.cos(b.wobble);
          const bw = b.shape === "strip" ? b.w * 0.45 : b.w;
          const bh = (b.shape === "strip" ? b.h * 1.8 : b.h) * sy;
          ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
        }
        ctx.restore();
      }
      for (const p of poppers) drawCone(p);
      ctx.globalAlpha = 1;
      if (elapsed < DURATION_MS) {
        raf = requestAnimationFrame(loop);
      } else {
        doneRef.current?.();
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70] h-full w-full" />;
}

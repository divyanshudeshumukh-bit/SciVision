import { useEffect, useRef, useState } from 'react';

interface OpeningSplashProps {
  onComplete: () => void;
}

export function OpeningSplash({ onComplete }: OpeningSplashProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const completedRef = useRef(false);
  const skipTimerRef = useRef<number | null>(null);
  const [fading, setFading] = useState(false);

  const finishOnce = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  };

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    if (prefersReduced) {
      const quickTimer = window.setTimeout(() => {
        finishOnce();
      }, 650);
      return () => {
        window.clearTimeout(quickTimer);
        if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
      };
    }

    const fadeTimer = window.setTimeout(() => setFading(true), 2100);
    const doneTimer = window.setTimeout(() => finishOnce(), 2550);

    const canvas = canvasRef.current;
    if (!canvas) {
      return () => {
        clearTimeout(fadeTimer);
        clearTimeout(doneTimer);
      };
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return () => {
        clearTimeout(fadeTimer);
        clearTimeout(doneTimer);
      };
    }

    let animId = 0;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const count = Math.min(36, Math.max(18, Math.floor(window.innerWidth / 42)));
    const stars = Array.from({ length: count }, (_, idx) => ({
      angle: (idx / count) * Math.PI * 2,
      radius: 120 + ((idx * 67) % Math.max(180, Math.min(window.innerWidth, window.innerHeight) * 0.44)),
      speed: (idx % 2 === 0 ? 1 : -1) * (0.0007 + (idx % 5) * 0.00025),
      size: 1 + (idx % 3) * 0.65,
    }));

    const startTs = performance.now();
    const draw = (now: number) => {
      const elapsed = now - startTs;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);

      // Subtle crosshair hairlines
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();

      // Concentric calibration rings
      const baseR = Math.min(w, h) * 0.22;
      [0.65, 1, 1.42].forEach((mul, ringIdx) => {
        ctx.strokeStyle =
          ringIdx === 1 ? 'rgba(34, 211, 238, 0.16)' : 'rgba(96, 165, 250, 0.09)';
        ctx.setLineDash(ringIdx === 0 ? [4, 6] : []);
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * mul, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // Sweeping arc
      const sweepAngle = (elapsed * 0.0014) % (Math.PI * 2);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR, sweepAngle, sweepAngle + 0.9);
      ctx.stroke();

      // Subtle orbital reference nodes
      for (const s of stars) {
        s.angle += s.speed;
        const x = cx + Math.cos(s.angle) * s.radius;
        const y = cy + Math.sin(s.angle) * s.radius * 0.85;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.48)';
        ctx.beginPath();
        ctx.arc(x, y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
      if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSkip = () => {
    setFading(true);
    if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    skipTimerRef.current = window.setTimeout(finishOnce, 200);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#04070D] transition-opacity duration-400 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      role="dialog"
      aria-label="SciVision opening sequence"
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      />

      <div className="relative z-10 flex flex-col items-center gap-4 px-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-md border border-dark-primary/35 bg-[#060911]/90">
          <svg
            className="h-10 w-10"
            viewBox="0 0 40 40"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="20"
              cy="20"
              r="14"
              stroke="#22D3EE"
              strokeWidth="1.5"
              strokeDasharray="3.5 3"
            />
            <ellipse
              cx="20"
              cy="20"
              rx="16"
              ry="6.5"
              transform="rotate(-26 20 20)"
              stroke="#14B8A6"
              strokeWidth="1.4"
            />
            <circle cx="20" cy="20" r="3.6" fill="#22D3EE" />
            <circle cx="31" cy="11" r="2.1" fill="#10B981" />
          </svg>
        </div>

        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-[42px] font-semibold tracking-tight text-dark-on-surface sm:text-[50px]">
              SciVision
            </h1>
            <span className="border-l border-dark-primary/40 pl-2 font-mono text-[11px] tracking-[0.2em] text-dark-primary">
              SV
            </span>
          </div>
          <p className="font-mono text-[11px] tracking-[0.18em] uppercase text-dark-on-surface-variant">
            Explore · Visualise · Understand
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={handleSkip}
        className="absolute right-8 bottom-8 z-10 rounded-md border border-dark-outline-variant bg-[#060911]/90 px-4 py-1.5 font-mono text-[11px] text-dark-on-surface-variant transition-colors hover:border-dark-primary hover:text-dark-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
      >
        Skip
      </button>
    </div>
  );
}

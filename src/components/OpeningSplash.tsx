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

    const count = Math.min(54, Math.max(24, Math.floor(window.innerWidth / 28)));
    const nodes = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 0.45,
      vy: (Math.random() - 0.5) * 0.45,
      r: 1.4 + Math.random() * 1.6,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const maxDist = 145;

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        a.x += a.vx;
        a.y += a.vy;
        if (a.x < 0 || a.x > canvas.width) a.vx *= -1;
        if (a.y < 0 || a.y > canvas.height) a.vy *= -1;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < maxDist) {
            const alpha = (1 - dist / maxDist) * 0.22;
            ctx.strokeStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }

        ctx.fillStyle = 'rgba(20, 184, 166, 0.72)';
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();
      }
      animId = requestAnimationFrame(draw);
    };

    draw();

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

      <div className="relative z-10 flex flex-col items-center gap-5 px-6 text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-dark-primary/30 bg-dark-surface-container/80 backdrop-blur-sm">
          <svg
            className="h-12 w-12"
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
              strokeDasharray="4 3"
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
            <circle cx="20" cy="20" r="4" fill="#22D3EE" />
            <circle cx="31" cy="11" r="2.2" fill="#10B981" />
          </svg>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-[40px] font-semibold tracking-tight text-dark-on-surface sm:text-[48px]">
              SciVision
            </h1>
            <span className="rounded border border-dark-primary/30 bg-dark-surface-container px-2 py-0.5 font-mono text-[12px] text-dark-primary">
              SV
            </span>
          </div>
          <p className="font-label text-[14px] tracking-wide text-dark-on-surface-variant">
            Explore. Visualise. Understand.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={handleSkip}
        className="absolute bottom-8 right-8 z-10 rounded-lg border border-dark-outline-variant bg-dark-surface-container/80 px-4 py-2 font-label text-[12px] font-medium text-dark-on-surface-variant transition-colors hover:border-dark-primary hover:text-dark-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
      >
        Skip animation
      </button>
    </div>
  );
}

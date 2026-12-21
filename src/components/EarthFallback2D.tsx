import { useEffect, useRef } from 'react';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import worldData from 'world-atlas/countries-110m.json';
import type { GlobalGridSample, RadarFrame, RadarMetadata } from '../types/scivision';
import {
  buildRadarTileUrl,
  interpolateGridValue,
  sampleValueColor,
  type ClimateLayerId,
} from '../utils/climateAdapters';

interface EarthFallback2DProps {
  activeLayer: ClimateLayerId;
  globalGrid: GlobalGridSample[];
  radar: RadarMetadata | null;
  radarFrame: RadarFrame | null;
  irFrames?: RadarFrame[];
  selectedLat: number;
  selectedLon: number;
  selectedLocationLabel?: string;
  liveTempC?: number | null;
  onSelectLocation: (lat: number, lon: number) => void;
  reason?: string;
}

function drawCountries(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const topo = worldData as unknown as Topology<{ countries: GeometryCollection }>;
  const countries = feature(topo, topo.objects.countries);

  ctx.fillStyle = '#0d182b';
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 0.8;

  const projectX = (lon: number) => ((lon + 180) / 360) * w;
  const projectY = (lat: number) => ((90 - lat) / 180) * h;

  const traceRing = (ring: number[][]) => {
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = projectX(lon);
      const y = projectY(lat);
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        const prevLon = ring[i - 1][0];
        if (Math.abs(lon - prevLon) > 180) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
    }
  };

  for (const f of countries.features) {
    const geom = f.geometry;
    if (!geom) continue;
    ctx.beginPath();
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) traceRing(ring);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) traceRing(ring);
      }
    }
    ctx.fill();
    ctx.stroke();
  }
}

export function EarthFallback2D({
  activeLayer,
  globalGrid,
  radar,
  radarFrame,
  irFrames = [],
  selectedLat,
  selectedLon,
  selectedLocationLabel,
  liveTempC,
  onSelectLocation,
  reason,
}: EarthFallback2DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    let cancelled = false;

    const render = async () => {
      // Ocean base
      ctx.fillStyle = '#060c18';
      ctx.fillRect(0, 0, w, h);

      // Graticule
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.12)';
      ctx.lineWidth = 0.7;
      for (let lon = -150; lon <= 150; lon += 30) {
        const x = ((lon + 180) / 360) * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let lat = -60; lat <= 60; lat += 30) {
        const y = ((90 - lat) / 180) * h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Real Natural Earth country boundaries
      drawCountries(ctx, w, h);

      // Data overlay
      if (
        activeLayer !== 'base' &&
        activeLayer !== 'radar' &&
        activeLayer !== 'ir' &&
        globalGrid.length > 0
      ) {
        const cellW = 12;
        const cellH = 8;
        const off = document.createElement('canvas');
        off.width = Math.ceil(w / cellW);
        off.height = Math.ceil(h / cellH);
        const octx = off.getContext('2d');
        if (octx) {
          const img = octx.createImageData(off.width, off.height);
          for (let py = 0; py < off.height; py++) {
            const lat = 90 - ((py + 0.5) / off.height) * 180;
            for (let px = 0; px < off.width; px++) {
              const lon = ((px + 0.5) / off.width) * 360 - 180;
              const val = interpolateGridValue(lat, lon, globalGrid, activeLayer);
              if (val === null) continue;
              const [r, g, b, a] = sampleValueColor(activeLayer, val);
              const idx = (py * off.width + px) * 4;
              img.data[idx] = r;
              img.data[idx + 1] = g;
              img.data[idx + 2] = b;
              img.data[idx + 3] = Math.round(a * 0.78);
            }
          }
          octx.putImageData(img, 0, 0);
          ctx.drawImage(off, 0, 0, w, h);
        }

        if (activeLayer === 'wind') {
          ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
          ctx.lineWidth = 1.4;
          for (const s of globalGrid) {
            if (s.windSpeedKmh === null || s.windDirectionDeg === null) continue;
            const x = ((s.lon + 180) / 360) * w;
            const y = ((90 - s.lat) / 180) * h;
            const len = Math.max(6, Math.min(20, s.windSpeedKmh * 0.45));
            const toRad = (((s.windDirectionDeg + 180) % 360) * Math.PI) / 180;
            const dx = Math.sin(toRad) * len;
            const dy = -Math.cos(toRad) * len;
            ctx.beginPath();
            ctx.moveTo(x - dx * 0.35, y - dy * 0.35);
            ctx.lineTo(x + dx * 0.65, y + dy * 0.65);
            ctx.stroke();
          }
        }
      }

      const activeTileFrame =
        activeLayer === 'radar'
          ? radarFrame
          : activeLayer === 'ir'
          ? irFrames[irFrames.length - 1] ?? null
          : null;

      if ((activeLayer === 'radar' || activeLayer === 'ir') && radar && activeTileFrame) {
        const z = 2;
        const n = 4;
        const colorScheme = activeLayer === 'ir' ? 0 : radar.colorScheme;
        const tilePromises: Array<Promise<{ img: HTMLImageElement; x: number; y: number } | null>> = [];
        for (let ty = 0; ty < n; ty++) {
          for (let tx = 0; tx < n; tx++) {
            const url = buildRadarTileUrl(radar.host, activeTileFrame, z, tx, ty, 256, colorScheme);
            tilePromises.push(
              new Promise((resolve) => {
                const im = new Image();
                im.crossOrigin = 'anonymous';
                im.onload = () => resolve({ img: im, x: tx, y: ty });
                im.onerror = () => resolve(null);
                im.src = url;
              })
            );
          }
        }
        const loaded = await Promise.all(tilePromises);
        if (cancelled) return;
        const mercLat = (pyNorm: number) => {
          const yMerc = Math.PI * (1 - 2 * pyNorm);
          return (Math.atan(Math.sinh(yMerc)) * 180) / Math.PI;
        };
        for (const t of loaded) {
          if (!t) continue;
          const latTop = mercLat(t.y / n);
          const latBot = mercLat((t.y + 1) / n);
          const yTop = ((90 - latTop) / 180) * h;
          const yBot = ((90 - latBot) / 180) * h;
          ctx.drawImage(t.img, (t.x / n) * w, yTop, w / n, Math.max(1, yBot - yTop));
        }
      }

      // Selected marker
      const mx = ((selectedLon + 180) / 360) * w;
      const my = ((90 - selectedLat) / 180) * h;
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mx, my, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();

      // Crisp floating label pill
      if (selectedLocationLabel) {
        const tempPart =
          typeof liveTempC === 'number' && Number.isFinite(liveTempC)
            ? ` · ${liveTempC.toFixed(1)}°C`
            : '';
        const text = `${selectedLocationLabel}${tempPart}`;
        ctx.font = '600 12px "Source Code Pro", monospace';
        const metrics = ctx.measureText(text);
        const padX = 8;
        const boxW = metrics.width + padX * 2;
        const boxH = 22;
        const bx = mx + 14 + boxW > w - 8 ? mx - 14 - boxW : mx + 14;
        const by = Math.max(8, Math.min(h - boxH - 8, my - boxH / 2));
        ctx.fillStyle = 'rgba(6, 9, 17, 0.92)';
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
        ctx.lineWidth = 1;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);
        ctx.fillStyle = '#f1f5f9';
        ctx.fillText(text, bx + padX, by + 15);
      }
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [activeLayer, globalGrid, radar, radarFrame, irFrames, selectedLat, selectedLon, selectedLocationLabel, liveTempC]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const lon = Number((nx * 360 - 180).toFixed(3));
    const lat = Number((90 - ny * 180).toFixed(3));
    onSelectLocation(lat, lon);
  };

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center bg-[#060911] p-3">
      {reason && (
        <div className="mb-2 text-center font-mono text-[11px] text-amber-300/90">
          2D Equirectangular Projection — {reason}
        </div>
      )}
      <canvas
        ref={canvasRef}
        width={960}
        height={480}
        onClick={handleClick}
        className="h-auto max-h-[420px] w-full max-w-[960px] cursor-crosshair rounded-lg border border-dark-outline-variant"
        aria-label="Interactive 2D Earth climate projection"
      />
      <p className="mt-2 font-mono text-[11px] text-dark-on-surface-variant">
        Click anywhere on the map to sample live Open-Meteo model estimates.
      </p>
    </div>
  );
}

import type { GlobalGridSample, RadarFrame } from '../types/scivision';

export type ClimateLayerId =
  | 'base'
  | 'temperature'
  | 'humidity'
  | 'wind'
  | 'cloud'
  | 'precipitation'
  | 'radar'
  | 'ir';

export interface LayerMeta {
  id: ClimateLayerId;
  label: string;
  shortLabel: string;
  unit: string;
  classification: 'Reference' | 'Model Estimate' | 'Radar Reflectivity' | 'Satellite IR';
  provider: string;
  coverage: string;
  resolution: string;
  description: string;
  legendStops: Array<{ color: string; label: string }>;
  caveat: string;
}

export const CLIMATE_LAYERS: LayerMeta[] = [
  {
    id: 'temperature',
    label: '2m Air Temperature',
    shortLabel: 'Temp',
    unit: '°C',
    classification: 'Model Estimate',
    provider: 'Open-Meteo NWP',
    coverage: 'Global (64°N–50°S)',
    resolution: '~30°×18° (84 pts)',
    description: 'Global 2-meter air temperature sampled at 84 real coordinates.',
    legendStops: [
      { color: '#1e3a8a', label: '-20°' },
      { color: '#2563eb', label: '0°' },
      { color: '#10b981', label: '15°' },
      { color: '#f59e0b', label: '28°' },
      { color: '#dc2626', label: '40°+' },
    ],
    caveat: 'Coarse model-based estimate (~30°×18° grid), not direct station measurements.',
  },
  {
    id: 'humidity',
    label: 'Relative Humidity',
    shortLabel: 'Humidity',
    unit: '%',
    classification: 'Model Estimate',
    provider: 'Open-Meteo NWP',
    coverage: 'Global (64°N–50°S)',
    resolution: '~30°×18° (84 pts)',
    description: 'Near-surface relative humidity across the sampled global grid.',
    legendStops: [
      { color: '#92400e', label: '10%' },
      { color: '#d97706', label: '35%' },
      { color: '#0ea5e9', label: '65%' },
      { color: '#0284c7', label: '85%' },
      { color: '#1e3a8a', label: '100%' },
    ],
    caveat: 'Model estimate smoothed visually between real sampled grid coordinates.',
  },
  {
    id: 'wind',
    label: '10m Wind Speed & Direction',
    shortLabel: 'Wind',
    unit: 'km/h',
    classification: 'Model Estimate',
    provider: 'Open-Meteo NWP',
    coverage: 'Global (64°N–50°S)',
    resolution: '~30°×18° (84 pts)',
    description: '10-meter wind magnitude with directional arrows pointing downwind.',
    legendStops: [
      { color: '#334155', label: '0' },
      { color: '#0ea5e9', label: '15' },
      { color: '#22d3ee', label: '30' },
      { color: '#f59e0b', label: '50' },
      { color: '#ef4444', label: '70+ km/h' },
    ],
    caveat: 'Directional vectors show flow direction (from meteorological bearing + 180°).',
  },
  {
    id: 'cloud',
    label: 'Total Cloud Cover',
    shortLabel: 'Clouds',
    unit: '%',
    classification: 'Model Estimate',
    provider: 'Open-Meteo NWP',
    coverage: 'Global (64°N–50°S)',
    resolution: '~30°×18° (84 pts)',
    description: 'Numerical weather model cloud fraction (distinct from satellite imagery).',
    legendStops: [
      { color: 'rgba(226,232,240,0.08)', label: '0%' },
      { color: 'rgba(226,232,240,0.35)', label: '33%' },
      { color: 'rgba(226,232,240,0.65)', label: '66%' },
      { color: 'rgba(248,250,252,0.92)', label: '100%' },
    ],
    caveat: 'Model-derived cloud fraction. For real satellite clouds, use the IMD INSAT panel below.',
  },
  {
    id: 'precipitation',
    label: 'Model Precipitation',
    shortLabel: 'Precip',
    unit: 'mm',
    classification: 'Model Estimate',
    provider: 'Open-Meteo NWP',
    coverage: 'Global (64°N–50°S)',
    resolution: '~30°×18° (84 pts)',
    description: 'Current ~15-minute model-estimated precipitation rate.',
    legendStops: [
      { color: 'rgba(34,211,238,0.08)', label: '0' },
      { color: '#38bdf8', label: '0.5' },
      { color: '#2563eb', label: '2' },
      { color: '#7c3aed', label: '5' },
      { color: '#e11d48', label: '10+ mm' },
    ],
    caveat: 'Model estimate only — separate from observed radar reflectivity below.',
  },
  {
    id: 'radar',
    label: 'Weather Radar Reflectivity',
    shortLabel: 'Radar',
    unit: 'dBZ',
    classification: 'Radar Reflectivity',
    provider: 'RainViewer',
    coverage: 'Network-covered land regions',
    resolution: '256 px Mercator tile mosaic',
    description: 'Live composite weather-radar tiles projected onto the globe.',
    legendStops: [
      { color: '#0ea5e9', label: 'Light' },
      { color: '#22c55e', label: 'Mod' },
      { color: '#facc15', label: 'Heavy' },
      { color: '#f97316', label: 'Intense' },
      { color: '#dc2626', label: 'Extreme' },
    ],
    caveat: 'Best-effort public radar mosaic (not calibrated rainfall volume). Uncovered oceans appear clear.',
  },
  {
    id: 'ir',
    label: 'Satellite Thermal IR',
    shortLabel: 'IR',
    unit: 'BT',
    classification: 'Satellite IR',
    provider: 'RainViewer IR Feed',
    coverage: 'Global infrared composite (when available)',
    resolution: '256 px Mercator tile mosaic',
    description: 'Global thermal infrared cloud-top mosaic from RainViewer public satellite feed.',
    legendStops: [
      { color: '#1e293b', label: 'Warm/Clear' },
      { color: '#64748b', label: 'Low Cloud' },
      { color: '#cbd5e1', label: 'Mid Cloud' },
      { color: '#f8fafc', label: 'Cold Top' },
    ],
    caveat: 'RainViewer public feed may return 0 IR frames periodically; see IMD INSAT panel below for South Asia IR observations.',
  },
  {
    id: 'base',
    label: 'Geographic Reference Globe',
    shortLabel: 'Base',
    unit: 'deg',
    classification: 'Reference',
    provider: 'Natural Earth (world-atlas)',
    coverage: 'Global (90°N–90°S)',
    resolution: '1:110m vector coastlines',
    description: 'Clean country boundaries and graticule without atmospheric overlay.',
    legendStops: [
      { color: '#0e7490', label: 'Coastline' },
      { color: '#1e293b', label: 'Land' },
      { color: '#081224', label: 'Ocean' },
    ],
    caveat: '1:110m Natural Earth vector outlines bundled locally.',
  },
];

export function getLayerMeta(id: ClimateLayerId): LayerMeta {
  return CLIMATE_LAYERS.find((l) => l.id === id) ?? CLIMATE_LAYERS[0];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function lerpRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
  ];
}

export function sampleValueColor(
  layer: Exclude<ClimateLayerId, 'base' | 'radar' | 'ir'>,
  value: number
): [number, number, number, number] {
  if (layer === 'temperature') {
    const stops: Array<[number, [number, number, number]]> = [
      [-20, [30, 58, 138]],
      [0, [37, 99, 235]],
      [15, [16, 185, 129]],
      [28, [245, 158, 11]],
      [40, [220, 38, 38]],
    ];
    if (value <= stops[0][0]) return [...stops[0][1], 145];
    for (let i = 0; i < stops.length - 1; i++) {
      if (value <= stops[i + 1][0]) {
        const t = (value - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
        return [...lerpRgb(stops[i][1], stops[i + 1][1], t), 145];
      }
    }
    return [...stops[stops.length - 1][1], 155];
  }

  if (layer === 'humidity') {
    const stops: Array<[number, [number, number, number]]> = [
      [10, [146, 64, 14]],
      [35, [217, 119, 6]],
      [65, [14, 165, 233]],
      [85, [2, 132, 199]],
      [100, [30, 58, 138]],
    ];
    if (value <= stops[0][0]) return [...stops[0][1], 135];
    for (let i = 0; i < stops.length - 1; i++) {
      if (value <= stops[i + 1][0]) {
        const t = (value - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
        return [...lerpRgb(stops[i][1], stops[i + 1][1], t), 135];
      }
    }
    return [...stops[stops.length - 1][1], 145];
  }

  if (layer === 'wind') {
    const stops: Array<[number, [number, number, number]]> = [
      [0, [51, 65, 85]],
      [15, [14, 165, 233]],
      [30, [34, 211, 238]],
      [50, [245, 158, 11]],
      [70, [239, 68, 68]],
    ];
    if (value <= stops[0][0]) return [...stops[0][1], 80];
    for (let i = 0; i < stops.length - 1; i++) {
      if (value <= stops[i + 1][0]) {
        const t = (value - stops[i][0]) / (stops[i + 1][0] - stops[i][0]);
        return [...lerpRgb(stops[i][1], stops[i + 1][1], t), 125];
      }
    }
    return [...stops[stops.length - 1][1], 160];
  }

  if (layer === 'cloud') {
    const alpha = Math.round(Math.max(0, Math.min(1, value / 100)) * 205);
    return [226, 236, 248, alpha];
  }

  // precipitation
  if (value <= 0.02) return [0, 0, 0, 0];
  if (value < 0.5) return [56, 189, 248, Math.round(80 + value * 160)];
  if (value < 2) return [37, 99, 235, 175];
  if (value < 5) return [124, 58, 237, 200];
  return [225, 29, 72, 220];
}

export function extractSampleMetric(
  sample: GlobalGridSample,
  layer: Exclude<ClimateLayerId, 'base' | 'radar' | 'ir'>
): number | null {
  switch (layer) {
    case 'temperature':
      return sample.temperature2mC;
    case 'humidity':
      return sample.relativeHumidityPct;
    case 'wind':
      return sample.windSpeedKmh;
    case 'cloud':
      return sample.cloudCoverPct;
    case 'precipitation':
      return sample.precipitationMm;
  }
}

/**
 * Inverse-distance weighted interpolation on the sphere for smooth visual
 * continuity of the real Open-Meteo 84-point grid.
 */
export function interpolateGridValue(
  lat: number,
  lon: number,
  samples: GlobalGridSample[],
  layer: Exclude<ClimateLayerId, 'base' | 'radar' | 'ir'>
): number | null {
  if (!samples.length) return null;
  let num = 0;
  let den = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = extractSampleMetric(samples[i], layer);
    if (v === null || !Number.isFinite(v)) continue;
    let dLon = Math.abs(lon - samples[i].lon);
    if (dLon > 180) dLon = 360 - dLon;
    const dLat = lat - samples[i].lat;
    const distSq = dLat * dLat + (dLon * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (distSq < 0.04) return v;
    const w = 1 / (distSq * distSq);
    num += w * v;
    den += w;
  }
  return den > 0 ? num / den : null;
}

export function buildRadarTileUrl(
  host: string,
  frame: RadarFrame,
  z: number,
  x: number,
  y: number,
  tileSize = 256,
  colorScheme = 2
): string {
  const cleanHost = host.replace(/\/+$/, '');
  return `${cleanHost}${frame.path}/${tileSize}/${z}/${x}/${y}/${colorScheme}/1_1.png`;
}

/** Convert (lat, lon) in degrees to 3D Cartesian point on sphere of radius R (Three.js SphereGeometry UV alignment). */
export function latLonToVector3(
  latDeg: number,
  lonDeg: number,
  radius: number
): [number, number, number] {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return [x, y, z];
}

/** Inverse of latLonToVector3 for Three.js SphereGeometry click raycasting. */
export function vector3ToLatLon(x: number, y: number, z: number): { lat: number; lon: number } {
  const r = Math.sqrt(x * x + y * y + z * z) || 1;
  const clampedY = Math.max(-1, Math.min(1, y / r));
  const lat = 90 - (Math.acos(clampedY) * 180) / Math.PI;
  const lonRaw = (Math.atan2(z, -x) * 180) / Math.PI - 180;
  let lon = lonRaw;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return {
    lat: Number(lat.toFixed(3)),
    lon: Number(lon.toFixed(3)),
  };
}

export function isDataStale(
  isoTimestamp: string | null | undefined,
  maxAgeMinutes = 45
): boolean {
  if (!isoTimestamp) return true;
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return true;
  return Date.now() - ts > maxAgeMinutes * 60 * 1000;
}

export function formatUtcShort(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return 'Unavailable';
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return isoTimestamp;
  return new Date(ts).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function formatCompassBearing(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return `${Math.round(deg)}° ${dirs[idx]}`;
}

import { fetchWithRetry, withCacheAndDedup } from './cache.ts';
import type {
  GeoLocationResult,
  GlobalGridSample,
  HourlyWeatherPoint,
  LiveWeatherResponse,
  ProviderStatus,
  RadarFrame,
  RadarMetadata,
  SatelliteFeedResponse,
  SatelliteProductRecord,
} from './types.ts';

// Evenly spaced real global coordinates (12 longitudes × 7 latitudes = 84 points)
// covering major continents, polar margins, and ocean basins for one batched Open-Meteo call.
const GRID_LATS = [-50, -30, -10, 10, 28, 46, 64];
const GRID_LONS = [-165, -135, -105, -75, -45, -15, 15, 45, 75, 105, 135, 165];

export const GLOBAL_SAMPLE_COORDS: Array<{ lat: number; lon: number }> = (() => {
  const pts: Array<{ lat: number; lon: number }> = [];
  for (const lat of GRID_LATS) {
    for (const lon of GRID_LONS) {
      pts.push({ lat, lon });
    }
  }
  return pts;
})();

const RAINVIEWER_ALLOWED_HOST_RE = /^https:\/\/[a-z0-9.-]*rainviewer\.com$/i;

export interface ImdProductDef {
  id: string;
  satellite: 'INSAT-3D' | 'INSAT-3DR';
  channel: 'TIR-1' | 'WV' | 'VIS';
  wavelength: string;
  title: string;
  coverage: 'Asia Sector' | 'Full Disk';
  url: string;
  spatialResolution: string;
  boundsNote: string;
}

export const IMD_INSAT_PRODUCTS: ImdProductDef[] = [
  {
    id: 'insat3dr-asia-ir1',
    satellite: 'INSAT-3DR',
    channel: 'TIR-1',
    wavelength: '10.8 µm',
    title: 'INSAT-3DR Asia Sector — Thermal Infrared (TIR-1)',
    coverage: 'Asia Sector',
    url: 'https://mausam.imd.gov.in/Satellite/rswmo_ir1.jpg',
    spatialResolution: '~4 km nadir (quick-look JPEG)',
    boundsNote: 'Indian Ocean / South & Southeast Asia regional projection',
  },
  {
    id: 'insat3dr-asia-wv',
    satellite: 'INSAT-3DR',
    channel: 'WV',
    wavelength: '6.8 µm',
    title: 'INSAT-3DR Asia Sector — Water Vapour (WV)',
    coverage: 'Asia Sector',
    url: 'https://mausam.imd.gov.in/Satellite/rswmo_wv.jpg',
    spatialResolution: '~8 km nadir (quick-look JPEG)',
    boundsNote: 'Upper/mid-tropospheric moisture sector over Asia',
  },
  {
    id: 'insat3dr-asia-vis',
    satellite: 'INSAT-3DR',
    channel: 'VIS',
    wavelength: '0.65 µm',
    title: 'INSAT-3DR Asia Sector — Visible (VIS)',
    coverage: 'Asia Sector',
    url: 'https://mausam.imd.gov.in/Satellite/rswmo_vis.jpg',
    spatialResolution: '~1 km nadir (quick-look JPEG)',
    boundsNote: 'Daytime solar reflectance; dark at night over shadowed hemisphere',
  },
  {
    id: 'insat3d-asia-ir1',
    satellite: 'INSAT-3D',
    channel: 'TIR-1',
    wavelength: '10.8 µm',
    title: 'INSAT-3D Asia Sector — Thermal Infrared (TIR-1)',
    coverage: 'Asia Sector',
    url: 'https://mausam.imd.gov.in/Satellite/3Dasiasec_ir1.jpg',
    spatialResolution: '~4 km nadir (quick-look JPEG)',
    boundsNote: 'South Asia & surrounding ocean basins',
  },
  {
    id: 'insat3d-asia-wv',
    satellite: 'INSAT-3D',
    channel: 'WV',
    wavelength: '6.8 µm',
    title: 'INSAT-3D Asia Sector — Water Vapour (WV)',
    coverage: 'Asia Sector',
    url: 'https://mausam.imd.gov.in/Satellite/3Dasiasec_wv.jpg',
    spatialResolution: '~8 km nadir (quick-look JPEG)',
    boundsNote: 'Upper/mid-tropospheric water vapour distribution',
  },
  {
    id: 'insat3d-asia-vis',
    satellite: 'INSAT-3D',
    channel: 'VIS',
    wavelength: '0.65 µm',
    title: 'INSAT-3D Asia Sector — Visible (VIS)',
    coverage: 'Asia Sector',
    url: 'https://mausam.imd.gov.in/Satellite/3Dasiasec_vis.jpg',
    spatialResolution: '~1 km nadir (quick-look JPEG)',
    boundsNote: 'Daytime visible cloud & surface reflectance',
  },
  {
    id: 'insat3d-disk-ir1',
    satellite: 'INSAT-3D',
    channel: 'TIR-1',
    wavelength: '10.8 µm',
    title: 'INSAT-3D Full Disk — Thermal Infrared (TIR-1)',
    coverage: 'Full Disk',
    url: 'https://mausam.imd.gov.in/Satellite/3Dglobe_ir1.jpg',
    spatialResolution: '~4 km nadir (quick-look JPEG)',
    boundsNote: 'Geostationary full disk centered over 82°E',
  },
  {
    id: 'insat3d-disk-wv',
    satellite: 'INSAT-3D',
    channel: 'WV',
    wavelength: '6.8 µm',
    title: 'INSAT-3D Full Disk — Water Vapour (WV)',
    coverage: 'Full Disk',
    url: 'https://mausam.imd.gov.in/Satellite/3Dglobe_wv.jpg',
    spatialResolution: '~8 km nadir (quick-look JPEG)',
    boundsNote: 'Geostationary full disk moisture imagery',
  },
  {
    id: 'insat3d-disk-vis',
    satellite: 'INSAT-3D',
    channel: 'VIS',
    wavelength: '0.65 µm',
    title: 'INSAT-3D Full Disk — Visible (VIS)',
    coverage: 'Full Disk',
    url: 'https://mausam.imd.gov.in/Satellite/3Dglobe_vis.jpg',
    spatialResolution: '~1 km nadir (quick-look JPEG)',
    boundsNote: 'Geostationary full disk visible imagery (varies with solar illumination)',
  },
];

const IMD_PRODUCT_MAP = new Map(IMD_INSAT_PRODUCTS.map((p) => [p.id, p]));

const imageBufferCache = new Map<
  string,
  { buffer: Buffer; contentType: string; lastModified: string | null; cachedAt: number }
>();
const IMAGE_CACHE_TTL_MS = 5 * 60 * 1000;
const IMAGE_CACHE_MAX = 12;

export function isValidRainViewerHost(host: string): boolean {
  return RAINVIEWER_ALLOWED_HOST_RE.test(host.trim().replace(/\/+$/, ''));
}

export async function searchOpenMeteoLocations(
  rawQuery: string
): Promise<{ results: GeoLocationResult[]; status: ProviderStatus }> {
  const query = rawQuery.trim();
  if (query.length < 2) {
    return {
      results: [],
      status: {
        provider: 'open_meteo',
        label: 'Open-Meteo Geocoding',
        status: 'partial',
        recordCount: 0,
        message: 'Enter at least 2 characters to search global locations.',
      },
    };
  }

  const key = `om-geo:${query.toLowerCase()}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          query
        )}&count=8&language=en&format=json`;
        const res = await fetchWithRetry(url, { timeoutMs: 8000 });
        if (!res.ok) {
          return {
            results: [] as GeoLocationResult[],
            status: {
              provider: 'open_meteo' as const,
              label: 'Open-Meteo Geocoding',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Geocoding returned HTTP ${res.status}`,
            },
          };
        }
        const json = (await res.json()) as {
          results?: Array<{
            id?: number;
            name?: string;
            latitude?: number;
            longitude?: number;
            country?: string;
            country_code?: string;
            admin1?: string;
            elevation?: number;
            timezone?: string;
            population?: number;
          }>;
        };
        const results: GeoLocationResult[] = (json.results ?? [])
          .filter(
            (r) =>
              typeof r.latitude === 'number' &&
              typeof r.longitude === 'number' &&
              Boolean(r.name)
          )
          .map((r) => ({
            id: Number(r.id ?? 0),
            name: String(r.name),
            latitude: Number(r.latitude!.toFixed(4)),
            longitude: Number(r.longitude!.toFixed(4)),
            country: r.country ?? '',
            countryCode: r.country_code ?? '',
            admin1: r.admin1,
            elevation: typeof r.elevation === 'number' ? r.elevation : null,
            timezone: r.timezone ?? 'UTC',
            population: typeof r.population === 'number' ? r.population : null,
          }));
        return {
          results,
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo Geocoding',
            status: (results.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: results.length,
            latencyMs: Date.now() - start,
            message: results.length
              ? `Found ${results.length} matching global location(s)`
              : `No locations matched "${query}"`,
          },
        };
      } catch (err) {
        return {
          results: [] as GeoLocationResult[],
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo Geocoding',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Geocoding request failed',
          },
        };
      }
    },
    10 * 60 * 1000,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(2)) : null;
}

export async function fetchOpenMeteoCurrentAndHourly(
  latitude: number,
  longitude: number
): Promise<LiveWeatherResponse> {
  const lat = Math.max(-90, Math.min(90, latitude));
  const lon = Math.max(-180, Math.min(180, longitude));
  const key = `om-live:${lat.toFixed(2)}:${lon.toFixed(2)}`;

  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      const retrievedAt = new Date().toISOString();
      try {
        const currentVars = [
          'temperature_2m',
          'relative_humidity_2m',
          'apparent_temperature',
          'dew_point_2m',
          'surface_pressure',
          'pressure_msl',
          'wind_speed_10m',
          'wind_direction_10m',
          'wind_gusts_10m',
          'cloud_cover',
          'precipitation',
          'rain',
          'showers',
          'snowfall',
        ].join(',');
        const hourlyVars = [
          'temperature_2m',
          'relative_humidity_2m',
          'cloud_cover',
          'precipitation',
          'wind_speed_10m',
          'wind_direction_10m',
        ].join(',');
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(
          4
        )}&longitude=${lon.toFixed(
          4
        )}&current=${currentVars}&hourly=${hourlyVars}&forecast_days=2&timezone=UTC`;

        const res = await fetchWithRetry(url, { timeoutMs: 10000 });
        if (!res.ok) {
          return {
            current: null,
            hourly: [] as HourlyWeatherPoint[],
            status: {
              provider: 'open_meteo' as const,
              label: 'Open-Meteo Live Model',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Open-Meteo forecast API returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          latitude?: number;
          longitude?: number;
          elevation?: number;
          current?: Record<string, unknown>;
          current_units?: Record<string, string>;
          hourly?: {
            time?: string[];
            temperature_2m?: Array<number | null>;
            relative_humidity_2m?: Array<number | null>;
            cloud_cover?: Array<number | null>;
            precipitation?: Array<number | null>;
            wind_speed_10m?: Array<number | null>;
            wind_direction_10m?: Array<number | null>;
          };
        };

        const c = json.current ?? {};
        const validTime = typeof c.time === 'string' ? `${c.time}${c.time.endsWith('Z') ? '' : 'Z'}` : retrievedAt;
        const current = {
          latitude: typeof json.latitude === 'number' ? Number(json.latitude.toFixed(4)) : lat,
          longitude: typeof json.longitude === 'number' ? Number(json.longitude.toFixed(4)) : lon,
          elevation: typeof json.elevation === 'number' ? json.elevation : null,
          validTime,
          retrievedAt,
          updateIntervalSeconds: typeof c.interval === 'number' ? c.interval : 900,
          classification: 'model_estimate' as const,
          provider: 'Open-Meteo Forecast Model (best-match NWP)',
          dataNote:
            'Model-based estimate (~15-min model timing), not a direct local ground-station sensor reading.',
          temperature2mC: numOrNull(c.temperature_2m),
          apparentTemperatureC: numOrNull(c.apparent_temperature),
          dewPoint2mC: numOrNull(c.dew_point_2m),
          relativeHumidityPct: numOrNull(c.relative_humidity_2m),
          surfacePressureHpa: numOrNull(c.surface_pressure),
          pressureMslHpa: numOrNull(c.pressure_msl),
          windSpeedKmh: numOrNull(c.wind_speed_10m),
          windDirectionDeg: numOrNull(c.wind_direction_10m),
          windGustsKmh: numOrNull(c.wind_gusts_10m),
          cloudCoverPct: numOrNull(c.cloud_cover),
          precipitationMm: numOrNull(c.precipitation),
          rainMm: numOrNull(c.rain),
          showersMm: numOrNull(c.showers),
          snowfallCm: numOrNull(c.snowfall),
          missingFields: [
            c.temperature_2m == null ? 'temperature_2m' : null,
            c.relative_humidity_2m == null ? 'relative_humidity_2m' : null,
            c.surface_pressure == null ? 'surface_pressure' : null,
            c.wind_speed_10m == null ? 'wind_speed_10m' : null,
            c.cloud_cover == null ? 'cloud_cover' : null,
            c.precipitation == null ? 'precipitation' : null,
          ].filter((x): x is string => Boolean(x)),
        };

        const times = json.hourly?.time ?? [];
        const hourly: HourlyWeatherPoint[] = times.slice(0, 48).map((t, idx) => ({
          time: t.endsWith('Z') ? t : `${t}Z`,
          temperature2mC: numOrNull(json.hourly?.temperature_2m?.[idx]),
          relativeHumidityPct: numOrNull(json.hourly?.relative_humidity_2m?.[idx]),
          cloudCoverPct: numOrNull(json.hourly?.cloud_cover?.[idx]),
          precipitationMm: numOrNull(json.hourly?.precipitation?.[idx]),
          windSpeedKmh: numOrNull(json.hourly?.wind_speed_10m?.[idx]),
          windDirectionDeg: numOrNull(json.hourly?.wind_direction_10m?.[idx]),
        }));

        return {
          current,
          hourly,
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo Live Model',
            status: 'complete' as const,
            recordCount: hourly.length + 1,
            latencyMs: Date.now() - start,
            message: `Retrieved model estimate (valid ${validTime}) + ${hourly.length} hourly forecast steps`,
          },
        };
      } catch (err) {
        return {
          current: null,
          hourly: [] as HourlyWeatherPoint[],
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo Live Model',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Open-Meteo live request failed',
          },
        };
      }
    },
    2 * 60 * 1000,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchOpenMeteoGlobalGrid(): Promise<{
  samples: GlobalGridSample[];
  retrievedAt: string;
  validTime: string | null;
  classification: 'model_estimate';
  note: string;
  status: ProviderStatus;
}> {
  const key = 'om-global-grid-v1';
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      const retrievedAt = new Date().toISOString();
      try {
        const lats = GLOBAL_SAMPLE_COORDS.map((c) => c.lat).join(',');
        const lons = GLOBAL_SAMPLE_COORDS.map((c) => c.lon).join(',');
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,cloud_cover,precipitation&timezone=UTC`;
        const res = await fetchWithRetry(url, { timeoutMs: 14000 });
        if (!res.ok) {
          return {
            samples: [] as GlobalGridSample[],
            retrievedAt,
            validTime: null,
            classification: 'model_estimate' as const,
            note: 'Global model grid temporarily unavailable.',
            status: {
              provider: 'open_meteo' as const,
              label: 'Open-Meteo Global Grid',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Open-Meteo multi-point returned HTTP ${res.status}`,
            },
          };
        }

        const raw = (await res.json()) as unknown;
        const arr = Array.isArray(raw) ? raw : [raw];
        let validTime: string | null = null;
        const samples: GlobalGridSample[] = [];

        for (let i = 0; i < arr.length; i++) {
          const item = arr[i] as {
            latitude?: number;
            longitude?: number;
            current?: Record<string, unknown>;
          };
          const reqCoord = GLOBAL_SAMPLE_COORDS[i];
          const cur = item?.current;
          if (!cur) continue;
          if (!validTime && typeof cur.time === 'string') {
            validTime = cur.time.endsWith('Z') ? cur.time : `${cur.time}Z`;
          }
          samples.push({
            lat: typeof item.latitude === 'number' ? Number(item.latitude.toFixed(2)) : reqCoord.lat,
            lon: typeof item.longitude === 'number' ? Number(item.longitude.toFixed(2)) : reqCoord.lon,
            temperature2mC: numOrNull(cur.temperature_2m),
            relativeHumidityPct: numOrNull(cur.relative_humidity_2m),
            windSpeedKmh: numOrNull(cur.wind_speed_10m),
            windDirectionDeg: numOrNull(cur.wind_direction_10m),
            cloudCoverPct: numOrNull(cur.cloud_cover),
            precipitationMm: numOrNull(cur.precipitation),
          });
        }

        return {
          samples,
          retrievedAt,
          validTime,
          classification: 'model_estimate' as const,
          note: `${samples.length} real Open-Meteo model grid points (interpolated smoothly only for visual continuity; coarse ~30°×18° sampling).`,
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo Global Grid',
            status: (samples.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: samples.length,
            latencyMs: Date.now() - start,
            message: `Sampled ${samples.length} global model points (valid ${validTime ?? retrievedAt})`,
          },
        };
      } catch (err) {
        return {
          samples: [] as GlobalGridSample[],
          retrievedAt,
          validTime: null,
          classification: 'model_estimate' as const,
          note: 'Global model grid request failed.',
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo Global Grid',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error sampling global grid',
          },
        };
      }
    },
    10 * 60 * 1000,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchRainViewerMetadata(): Promise<{
  radar: RadarMetadata | null;
  satelliteIrFrames: RadarFrame[];
  status: ProviderStatus;
}> {
  const key = 'rainviewer:weather-maps';
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      const retrievedAt = new Date().toISOString();
      try {
        const res = await fetchWithRetry('https://api.rainviewer.com/public/weather-maps.json', {
          timeoutMs: 9000,
        });
        if (!res.ok) {
          return {
            radar: null,
            satelliteIrFrames: [] as RadarFrame[],
            status: {
              provider: 'rainviewer' as const,
              label: 'RainViewer Radar',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `RainViewer metadata returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          version?: string;
          generated?: number;
          host?: string;
          radar?: {
            past?: Array<{ time?: number; path?: string }>;
            nowcast?: Array<{ time?: number; path?: string }>;
          };
          satellite?: {
            infrared?: Array<{ time?: number; path?: string }>;
          };
        };

        const rawHost = typeof json.host === 'string' ? json.host.replace(/\/+$/, '') : '';
        if (!isValidRainViewerHost(rawHost)) {
          return {
            radar: null,
            satelliteIrFrames: [] as RadarFrame[],
            status: {
              provider: 'rainviewer' as const,
              label: 'RainViewer Radar',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: 'RainViewer returned an unexpected tile host.',
            },
          };
        }

        const mapFrames = (
          list: Array<{ time?: number; path?: string }> | undefined,
          kind: RadarFrame['kind']
        ): RadarFrame[] =>
          (Array.isArray(list) ? list : [])
            .filter(
              (f): f is { time: number; path: string } =>
                typeof f.time === 'number' &&
                typeof f.path === 'string' &&
                f.path.startsWith('/') &&
                !/\.\./.test(f.path)
            )
            .map((f) => ({
              time: f.time,
              isoTime: new Date(f.time * 1000).toISOString(),
              path: f.path,
              kind,
            }));

        const past = mapFrames(json.radar?.past, 'past');
        const nowcast = mapFrames(json.radar?.nowcast, 'nowcast');
        const infrared = mapFrames(json.satellite?.infrared, 'satellite_ir');

        const limitations = [
          'RainViewer provides best-effort composite weather-radar reflectivity, not calibrated ground rainfall volume.',
          'Coverage is concentrated where national radar networks share public feeds; oceans and unmonitored regions appear clear.',
        ];
        if (nowcast.length === 0) {
          limitations.push('RainViewer returned 0 nowcast forecast frames on the current public feed.');
        }
        if (infrared.length === 0) {
          limitations.push('RainViewer returned 0 global satellite infrared frames on the current public feed.');
        }

        return {
          radar: {
            host: rawHost,
            version: json.version ?? '2.0',
            generatedAt:
              typeof json.generated === 'number'
                ? new Date(json.generated * 1000).toISOString()
                : retrievedAt,
            retrievedAt,
            past,
            nowcast,
            tileSize: 256,
            colorScheme: 2,
            attribution: 'Weather radar tiles courtesy of RainViewer (best-effort public API)',
            limitations,
          },
          satelliteIrFrames: infrared,
          status: {
            provider: 'rainviewer' as const,
            label: 'RainViewer Radar',
            status: (past.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: past.length + nowcast.length,
            latencyMs: Date.now() - start,
            message: `Loaded ${past.length} historical radar frame(s), ${nowcast.length} nowcast frame(s), and ${infrared.length} IR frame(s)`,
          },
        };
      } catch (err) {
        return {
          radar: null,
          satelliteIrFrames: [] as RadarFrame[],
          status: {
            provider: 'rainviewer' as const,
            label: 'RainViewer Radar',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'RainViewer request failed',
          },
        };
      }
    },
    2 * 60 * 1000,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchSatelliteStatus(): Promise<SatelliteFeedResponse> {
  const key = 'sat-status-imd-rv-v1';
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      const retrievedAt = new Date().toISOString();

      const [rv, imdResults] = await Promise.all([
        fetchRainViewerMetadata(),
        Promise.all(
          IMD_INSAT_PRODUCTS.map(async (def): Promise<SatelliteProductRecord> => {
            try {
              const res = await fetchWithRetry(def.url, {
                method: 'HEAD',
                timeoutMs: 7000,
                retries: 1,
              });
              const lastModRaw = res.headers.get('last-modified');
              const lastModIso =
                lastModRaw && !Number.isNaN(Date.parse(lastModRaw))
                  ? new Date(lastModRaw).toISOString()
                  : null;
              const sizeHeader = res.headers.get('content-length');
              return {
                id: def.id,
                satellite: def.satellite,
                channel: def.channel,
                wavelength: def.wavelength,
                title: def.title,
                coverage: def.coverage,
                spatialResolution: def.spatialResolution,
                processingLevel: 'Public quick-look JPEG (brightness-scaled, uncalibrated)',
                available: res.ok,
                lastModified: lastModIso,
                sizeBytes: sizeHeader ? Number(sizeHeader) : null,
                imageUrl: `/api/climate/satellite-image/${encodeURIComponent(def.id)}`,
                sourceUrl: def.url,
                boundsNote: def.boundsNote,
                attribution: 'India Meteorological Department (IMD) — Satellite Meteorology Services',
                classification: 'original_observation',
                caveat:
                  def.channel === 'TIR-1'
                    ? 'Brightness-scaled infrared imagery — does not directly represent physical cloud-top temperature or height without radiometric calibration and atmospheric sounding.'
                    : def.channel === 'WV'
                    ? 'Water-vapour absorption channel highlighting mid-to-upper tropospheric moisture plumes; qualitative quick-look imagery.'
                    : 'Visible solar reflectance imagery; areas in local night appear dark.',
              };
            } catch {
              return {
                id: def.id,
                satellite: def.satellite,
                channel: def.channel,
                wavelength: def.wavelength,
                title: def.title,
                coverage: def.coverage,
                spatialResolution: def.spatialResolution,
                processingLevel: 'Public quick-look JPEG (brightness-scaled, uncalibrated)',
                available: false,
                lastModified: null,
                sizeBytes: null,
                imageUrl: `/api/climate/satellite-image/${encodeURIComponent(def.id)}`,
                sourceUrl: def.url,
                boundsNote: def.boundsNote,
                attribution: 'India Meteorological Department (IMD) — Satellite Meteorology Services',
                classification: 'original_observation',
                caveat: 'Temporarily unreachable from this server.',
              };
            }
          })
        ),
      ]);

      const availableCount = imdResults.filter((p) => p.available).length;
      const imdStatus: ProviderStatus = {
        provider: 'imd_insat',
        label: 'IMD INSAT-3D / 3DR',
        status: availableCount > 0 ? (availableCount === imdResults.length ? 'complete' : 'partial') : 'failed',
        recordCount: availableCount,
        latencyMs: Date.now() - start,
        message: `${availableCount}/${imdResults.length} live INSAT-3D/3DR quick-look products reachable`,
      };

      const mosdacStatus: ProviderStatus = {
        provider: 'mosdac',
        label: 'ISRO MOSDAC Archive',
        status: 'unavailable',
        recordCount: 0,
        message:
          'MOSDAC portal (mosdac.gov.in) is reachable, but programmatic HDF5/GeoTIFF satellite downloads require a registered MOSDAC account and authentication.',
      };

      return {
        retrievedAt,
        products: imdResults,
        rainViewerIrFrames: rv.satelliteIrFrames,
        rainViewerHost: rv.radar?.host ?? null,
        statuses: [imdStatus, mosdacStatus, rv.status],
        notes: [
          'IMD INSAT-3D and INSAT-3DR quick-look JPEGs are live-proxied from mausam.imd.gov.in to satisfy browser CORS restrictions.',
          'Quick-look JPEGs are visual observations only and are NOT converted into fabricated Kelvin temperature grids or cloud-height estimates.',
          'INSAT-3DS public quick-look imagery path was not publicly exposed during probing (HTTP 404).',
          'MOSDAC raw calibrated radiance datasets (HDF5/GeoTIFF) require authenticated user access and are not bypassed.',
        ],
      };
    },
    3 * 60 * 1000,
    (v) => v.products.some((p) => p.available)
  );

  return {
    ...data,
    statuses: data.statuses.map((s) =>
      s.provider === 'imd_insat' ? { ...s, cached } : s
    ),
  };
}

export async function fetchAllowlistedSatelliteImage(productId: string): Promise<{
  buffer: Buffer;
  contentType: string;
  lastModified: string | null;
} | null> {
  const def = IMD_PRODUCT_MAP.get(productId);
  if (!def) return null;

  const existing = imageBufferCache.get(productId);
  if (existing && Date.now() - existing.cachedAt < IMAGE_CACHE_TTL_MS) {
    return {
      buffer: existing.buffer,
      contentType: existing.contentType,
      lastModified: existing.lastModified,
    };
  }

  const res = await fetchWithRetry(def.url, { timeoutMs: 12000, retries: 1 });
  if (!res.ok) return null;

  const contentType = res.headers.get('content-type') || 'image/jpeg';
  if (!contentType.startsWith('image/')) return null;

  const arrayBuf = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  const lastModified = res.headers.get('last-modified');

  if (imageBufferCache.size >= IMAGE_CACHE_MAX) {
    const oldestKey = imageBufferCache.keys().next().value;
    if (oldestKey) imageBufferCache.delete(oldestKey);
  }
  imageBufferCache.set(productId, {
    buffer,
    contentType,
    lastModified,
    cachedAt: Date.now(),
  });

  return { buffer, contentType, lastModified };
}

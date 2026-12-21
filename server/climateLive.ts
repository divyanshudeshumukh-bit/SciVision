import { fetchWithRetry, withCacheAndDedup } from './cache.ts';
import type {
  ClimateClimatologyResponse,
  GeoLocationResult,
  GlobalGridSample,
  HourlyWeatherPoint,
  LiveWeatherResponse,
  MonthlyClimatologyPoint,
  ProviderStatus,
  RadarFrame,
  RadarMetadata,
  SatelliteFeedResponse,
  SatelliteProductRecord,
  SeasonalClimatologySummary,
  TerrainProfileResponse,
  TerrainSample,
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

const LOCATION_ALIASES: Record<string, string> = {
  yacutsk: 'Yakutsk',
  yakustk: 'Yakutsk',
  yakutk: 'Yakutsk',
  mumbay: 'Mumbai',
  bombay: 'Mumbai',
  dehli: 'Delhi',
  delli: 'Delhi',
  'new delli': 'New Delhi',
  tokoyo: 'Tokyo',
  tokio: 'Tokyo',
  himalya: 'Himalayas',
  himalaya: 'Himalayas',
  himalyas: 'Himalayas',
  sahra: 'Sahara Desert',
  sahara: 'Sahara Desert',
  amazone: 'Amazon Rainforest',
  amazon: 'Amazon Rainforest',
  poona: 'Pune',
  puna: 'Pune',
  banglore: 'Bengaluru',
  bangalore: 'Bengaluru',
  singapoor: 'Singapore',
  singapor: 'Singapore',
  londn: 'London',
  parris: 'Paris',
  berln: 'Berlin',
  sidney: 'Sydney',
  bejing: 'Beijing',
  peking: 'Beijing',
  calcutta: 'Kolkata',
  madras: 'Chennai',
  artcic: 'Arctic Circle',
  'artic circle': 'Arctic Circle',
};

interface ReferenceRegionDef {
  id: number;
  name: string;
  aliases: string[];
  latitude: number;
  longitude: number;
  country: string;
  countryCode: string;
  admin1: string;
  elevation: number | null;
  timezone: string;
  kind: 'region' | 'landmark';
}

const REFERENCE_REGIONS: ReferenceRegionDef[] = [
  {
    id: 900001,
    name: 'Sahara Desert',
    aliases: ['sahara', 'sahara desert', 'central sahara'],
    latitude: 23.4162,
    longitude: 12.6628,
    country: 'North Africa',
    countryCode: 'AFR',
    admin1: 'Subtropical Arid Belt',
    elevation: 620,
    timezone: 'Africa/Tripoli',
    kind: 'region',
  },
  {
    id: 900002,
    name: 'Amazon Rainforest',
    aliases: ['amazon', 'amazon rainforest', 'amazon basin', 'amazonia'],
    latitude: -3.4653,
    longitude: -62.2159,
    country: 'Brazil / South America',
    countryCode: 'BR',
    admin1: 'Central Amazon Basin',
    elevation: 45,
    timezone: 'America/Manaus',
    kind: 'region',
  },
  {
    id: 900003,
    name: 'Himalayas',
    aliases: ['himalayas', 'himalaya', 'himalayan range', 'the himalayas'],
    latitude: 28.5983,
    longitude: 83.9311,
    country: 'Nepal / South Asia',
    countryCode: 'NP',
    admin1: 'High Himalaya',
    elevation: 4200,
    timezone: 'Asia/Kathmandu',
    kind: 'landmark',
  },
  {
    id: 900004,
    name: 'Mount Everest',
    aliases: ['mount everest', 'mt everest', 'everest', 'sagarmatha', 'chomolungma'],
    latitude: 27.9881,
    longitude: 86.925,
    country: 'Nepal / China',
    countryCode: 'NP',
    admin1: 'Mahalangur Himal',
    elevation: 8848,
    timezone: 'Asia/Kathmandu',
    kind: 'landmark',
  },
  {
    id: 900005,
    name: 'Arctic Circle',
    aliases: ['arctic circle', 'the arctic', 'arctic region', 'arctic'],
    latitude: 66.5633,
    longitude: 25.8473,
    country: 'Polar Region',
    countryCode: 'ARC',
    admin1: '66.56°N Latitude Band',
    elevation: 110,
    timezone: 'UTC',
    kind: 'region',
  },
  {
    id: 900006,
    name: 'Antarctic Circle',
    aliases: ['antarctic circle', 'antarctica', 'the antarctic', 'south pole region'],
    latitude: -66.5633,
    longitude: 0.0,
    country: 'Antarctica',
    countryCode: 'AQ',
    admin1: '66.56°S Latitude Band',
    elevation: 25,
    timezone: 'UTC',
    kind: 'region',
  },
  {
    id: 900007,
    name: 'Equator',
    aliases: ['equator', 'the equator', 'equatorial belt'],
    latitude: 0.0,
    longitude: 18.0,
    country: 'Equatorial Reference',
    countryCode: 'EQ',
    admin1: '0.00° Latitude Reference',
    elevation: 310,
    timezone: 'UTC',
    kind: 'region',
  },
  {
    id: 900008,
    name: 'Tibetan Plateau',
    aliases: ['tibetan plateau', 'tibet plateau', 'qinghai-tibet plateau'],
    latitude: 32.5,
    longitude: 88.5,
    country: 'China / Central Asia',
    countryCode: 'CN',
    admin1: 'High-Altitude Plateau',
    elevation: 4650,
    timezone: 'Asia/Shanghai',
    kind: 'region',
  },
  {
    id: 900009,
    name: 'Great Barrier Reef',
    aliases: ['great barrier reef', 'barrier reef'],
    latitude: -18.2871,
    longitude: 147.6992,
    country: 'Australia',
    countryCode: 'AU',
    admin1: 'Coral Sea / Queensland',
    elevation: 0,
    timezone: 'Australia/Brisbane',
    kind: 'landmark',
  },
  {
    id: 900010,
    name: 'Greenland Ice Sheet',
    aliases: ['greenland ice sheet', 'greenland', 'summit camp'],
    latitude: 72.5796,
    longitude: -38.4588,
    country: 'Greenland',
    countryCode: 'GL',
    admin1: 'Interior Ice Dome',
    elevation: 3216,
    timezone: 'America/Nuuk',
    kind: 'region',
  },
  {
    id: 900011,
    name: 'Atacama Desert',
    aliases: ['atacama', 'atacama desert'],
    latitude: -23.8634,
    longitude: -69.1328,
    country: 'Chile',
    countryCode: 'CL',
    admin1: 'Antofagasta Region',
    elevation: 2300,
    timezone: 'America/Santiago',
    kind: 'region',
  },
  {
    id: 900012,
    name: 'Gobi Desert',
    aliases: ['gobi', 'gobi desert'],
    latitude: 42.59,
    longitude: 103.43,
    country: 'Mongolia / China',
    countryCode: 'MN',
    admin1: 'Central Asian Steppe-Desert',
    elevation: 1320,
    timezone: 'Asia/Ulaanbaatar',
    kind: 'region',
  },
  {
    id: 900013,
    name: 'Death Valley',
    aliases: ['death valley', 'furnace creek'],
    latitude: 36.4614,
    longitude: -116.8669,
    country: 'United States',
    countryCode: 'US',
    admin1: 'California',
    elevation: -58,
    timezone: 'America/Los_Angeles',
    kind: 'landmark',
  },
];

export function normalizeLocationAlias(rawQuery: string): string {
  const cleaned = rawQuery.trim().replace(/\s+/g, ' ');
  const key = cleaned.toLowerCase();
  if (LOCATION_ALIASES[key]) return LOCATION_ALIASES[key];
  // Handle "Yacutsk, Russia" by checking first token before comma
  const parts = cleaned.split(',');
  if (parts.length > 1) {
    const firstKey = parts[0].trim().toLowerCase();
    if (LOCATION_ALIASES[firstKey]) {
      return `${LOCATION_ALIASES[firstKey]}, ${parts.slice(1).join(',').trim()}`;
    }
  }
  return cleaned;
}

export function matchReferenceRegion(rawQuery: string): GeoLocationResult | null {
  const key = rawQuery.trim().toLowerCase().replace(/\s+/g, ' ');
  const found = REFERENCE_REGIONS.find(
    (r) => r.name.toLowerCase() === key || r.aliases.includes(key)
  );
  if (!found) return null;
  return {
    id: found.id,
    name: found.name,
    latitude: found.latitude,
    longitude: found.longitude,
    country: found.country,
    countryCode: found.countryCode,
    admin1: found.admin1,
    elevation: found.elevation,
    timezone: found.timezone,
    population: null,
    kind: found.kind,
    source: 'reference_region',
  };
}

export function parseCoordinateQuery(
  rawQuery: string
): { latitude: number; longitude: number } | null {
  const q = rawQuery.trim();
  // Matches: "62.03, 129.73" | "62.03 129.73" | "28.61 N, 77.21 E" | "28.61°N 77.21°E"
  const re =
    /^([+-]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i;
  const m = q.match(re);
  if (!m) return null;
  let lat = Number(m[1]);
  let lon = Number(m[3]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (m[2]) {
    if (m[2].toUpperCase() === 'S') lat = -Math.abs(lat);
    if (m[2].toUpperCase() === 'N') lat = Math.abs(lat);
  }
  if (m[4]) {
    if (m[4].toUpperCase() === 'W') lon = -Math.abs(lon);
    if (m[4].toUpperCase() === 'E') lon = Math.abs(lon);
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    latitude: Number(lat.toFixed(4)),
    longitude: Number(lon.toFixed(4)),
  };
}

async function fetchElevationPoint(lat: number, lon: number): Promise<number | null> {
  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(
      4
    )}&longitude=${lon.toFixed(4)}`;
    const res = await fetchWithRetry(url, { timeoutMs: 6000, retries: 1 });
    if (!res.ok) return null;
    const json = (await res.json()) as { elevation?: Array<number | null> };
    const val = json.elevation?.[0];
    return typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : null;
  } catch {
    return null;
  }
}

async function searchNominatimFallback(query: string): Promise<GeoLocationResult[]> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
      query
    )}&format=json&limit=6&addressdetails=1`;
    const res = await fetchWithRetry(url, {
      timeoutMs: 8000,
      retries: 1,
      userAgent: 'SciVision-Climate-Explorer/1.0',
      accept: 'application/json',
    });
    if (!res.ok) return [];
    const items = (await res.json()) as Array<{
      place_id?: number;
      lat?: string;
      lon?: string;
      name?: string;
      display_name?: string;
      class?: string;
      type?: string;
      address?: {
        country?: string;
        country_code?: string;
        state?: string;
        region?: string;
      };
    }>;

    const looksNatural =
      /\b(desert|rainforest|forest|mountain|mountains|range|peak|valley|river|lake|sea|ocean|glacier|ice|plateau|island|bay|gulf|cape|peninsula|basin|reef|circle|tundra|steppe)\b/i.test(
        query
      );

    return items
      .filter((item) => {
        if (!item.lat || !item.lon) return false;
        if (looksNatural && (item.class === 'highway' || item.class === 'building')) {
          return false;
        }
        return true;
      })
      .map((item, idx) => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        const isLandmark =
          item.class === 'natural' ||
          item.type === 'peak' ||
          item.type === 'desert' ||
          item.type === 'forest';
        const shortName =
          item.name?.trim() ||
          item.display_name?.split(',')[0]?.trim() ||
          query;
        return {
          id: Number(item.place_id ?? 800000 + idx),
          name: shortName,
          latitude: Number(lat.toFixed(4)),
          longitude: Number(lon.toFixed(4)),
          country: item.address?.country ?? '',
          countryCode: (item.address?.country_code ?? '').toUpperCase(),
          admin1: item.address?.state ?? item.address?.region,
          elevation: null,
          timezone: 'UTC',
          population: null,
          kind: (isLandmark ? 'landmark' : 'region') as GeoLocationResult['kind'],
          source: 'nominatim' as const,
        };
      });
  } catch {
    return [];
  }
}

export async function searchOpenMeteoLocations(
  rawQuery: string
): Promise<{ results: GeoLocationResult[]; status: ProviderStatus }> {
  const originalQuery = rawQuery.trim();
  if (originalQuery.length < 2) {
    return {
      results: [],
      status: {
        provider: 'open_meteo',
        label: 'Global Geocoding',
        status: 'partial',
        recordCount: 0,
        message: 'Enter at least 2 characters to search global locations.',
      },
    };
  }

  // 1. Direct coordinate query (e.g. "62.03, 129.73" or "28.61 N, 77.21 E")
  const coords = parseCoordinateQuery(originalQuery);
  if (coords) {
    const elevation = await fetchElevationPoint(coords.latitude, coords.longitude);
    const latLabel = `${Math.abs(coords.latitude).toFixed(2)}°${coords.latitude >= 0 ? 'N' : 'S'}`;
    const lonLabel = `${Math.abs(coords.longitude).toFixed(2)}°${coords.longitude >= 0 ? 'E' : 'W'}`;
    const result: GeoLocationResult = {
      id: Math.round((coords.latitude + 90) * 100000 + (coords.longitude + 180) * 100),
      name: `${latLabel}, ${lonLabel}`,
      latitude: coords.latitude,
      longitude: coords.longitude,
      country: 'Coordinates',
      countryCode: 'XY',
      admin1: 'Exact Geographic Point',
      elevation,
      timezone: 'UTC',
      population: null,
      kind: 'coordinates',
      source: 'coordinates',
    };
    return {
      results: [result],
      status: {
        provider: 'open_meteo',
        label: 'Coordinate Resolver',
        status: 'complete',
        recordCount: 1,
        message: `Resolved direct coordinates (${latLabel}, ${lonLabel})`,
      },
    };
  }

  // 2. Normalize common spelling mistakes / aliases (e.g., "Yacutsk" -> "Yakutsk")
  const normalizedQuery = normalizeLocationAlias(originalQuery);
  const aliasApplied = normalizedQuery.toLowerCase() !== originalQuery.toLowerCase();

  // 3. Curated major geographic regions / landmarks (prevents Nominatim street collisions like "Arctic Circle" -> Texas street)
  const refMatch =
    matchReferenceRegion(normalizedQuery) ?? matchReferenceRegion(originalQuery);
  if (refMatch) {
    return {
      results: [refMatch],
      status: {
        provider: 'open_meteo',
        label: 'Geographic Region Reference',
        status: 'complete',
        recordCount: 1,
        message: aliasApplied
          ? `Matched reference region "${refMatch.name}" (corrected from "${originalQuery}")`
          : `Matched geographic region "${refMatch.name}"`,
      },
    };
  }

  const key = `om-geo-v2:${normalizedQuery.toLowerCase()}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      // Support "City, Country" style queries cleanly for Open-Meteo geocoding
      const primaryToken = normalizedQuery.split(',')[0].trim();
      const countryFilter = normalizedQuery.includes(',')
        ? normalizedQuery.split(',').slice(1).join(' ').trim().toLowerCase()
        : '';

      let openMeteoResults: GeoLocationResult[] = [];
      let openMeteoFailed = false;
      try {
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          primaryToken
        )}&count=10&language=en&format=json`;
        const res = await fetchWithRetry(url, { timeoutMs: 8000 });
        if (res.ok) {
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
              feature_code?: string;
            }>;
          };
          openMeteoResults = (json.results ?? [])
            .filter(
              (r) =>
                typeof r.latitude === 'number' &&
                typeof r.longitude === 'number' &&
                Boolean(r.name)
            )
            .map((r) => {
              const isPeakOrLandmark = Boolean(
                r.feature_code && /^(MT|MTS|PK|VLC|RGN|DSRT|FRST|LK|RV)/.test(r.feature_code)
              );
              return {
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
                kind: (isPeakOrLandmark ? 'landmark' : 'city') as GeoLocationResult['kind'],
                source: 'open_meteo' as const,
              };
            });

          if (countryFilter) {
            const narrowed = openMeteoResults.filter(
              (r) =>
                r.country.toLowerCase().includes(countryFilter) ||
                r.countryCode.toLowerCase() === countryFilter ||
                (r.admin1 ?? '').toLowerCase().includes(countryFilter)
            );
            if (narrowed.length > 0) {
              openMeteoResults = narrowed;
            }
          }
        } else {
          openMeteoFailed = true;
        }
      } catch {
        openMeteoFailed = true;
      }

      if (openMeteoResults.length > 0) {
        return {
          results: openMeteoResults.slice(0, 8),
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo Geocoding',
            status: 'complete' as const,
            recordCount: Math.min(openMeteoResults.length, 8),
            latencyMs: Date.now() - start,
            message: aliasApplied
              ? `Found ${Math.min(openMeteoResults.length, 8)} match(es) for "${normalizedQuery}" (corrected from "${originalQuery}")`
              : `Found ${Math.min(openMeteoResults.length, 8)} matching global location(s)`,
          },
        };
      }

      // 4. Secondary fallback: OpenStreetMap Nominatim (great for deserts, rainforests, landmarks)
      const nominatimResults = await searchNominatimFallback(normalizedQuery);
      if (nominatimResults.length > 0) {
        return {
          results: nominatimResults.slice(0, 6),
          status: {
            provider: 'open_meteo' as const,
            label: 'OpenStreetMap Nominatim Fallback',
            status: 'complete' as const,
            recordCount: Math.min(nominatimResults.length, 6),
            latencyMs: Date.now() - start,
            message: `Found ${Math.min(nominatimResults.length, 6)} geographic match(es) via Nominatim fallback`,
          },
        };
      }

      return {
        results: [] as GeoLocationResult[],
        status: {
          provider: 'open_meteo' as const,
          label: 'Global Geocoding',
          status: (openMeteoFailed ? 'failed' : 'partial') as ProviderStatus['status'],
          recordCount: 0,
          latencyMs: Date.now() - start,
          message: openMeteoFailed
            ? 'Geocoding service temporarily failed'
            : `No locations matched "${originalQuery}"`,
        },
      };
    },
    30 * 60 * 1000,
    (v) => v.results.length > 0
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

const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const DAYS_IN_MONTH = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function cleanNasaPowerValue(v: unknown, fillValue = -999): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (v <= fillValue + 0.01) return null;
  return v;
}

function avgOf(values: Array<number | null>): number | null {
  const valid = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  if (valid.length === 0) return null;
  return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2));
}

function sumOf(values: Array<number | null>): number | null {
  const valid = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  if (valid.length === 0) return null;
  return Number(valid.reduce((a, b) => a + b, 0).toFixed(1));
}

export function aggregateNasaPowerClimatology(
  parameterMap: Record<string, Record<string, number> | undefined>,
  fillValue = -999
): {
  annual: ClimateClimatologyResponse['annual'];
  monthly: MonthlyClimatologyPoint[];
  seasonal: SeasonalClimatologySummary[];
} {
  const monthly: MonthlyClimatologyPoint[] = MONTH_KEYS.map((mk, idx) => {
    const t2m = cleanNasaPowerValue(parameterMap.T2M?.[mk], fillValue);
    const tMax = cleanNasaPowerValue(parameterMap.T2M_MAX?.[mk], fillValue);
    const tMin = cleanNasaPowerValue(parameterMap.T2M_MIN?.[mk], fillValue);
    const pDay = cleanNasaPowerValue(parameterMap.PRECTOTCORR?.[mk], fillValue);
    const rh = cleanNasaPowerValue(parameterMap.RH2M?.[mk], fillValue);
    const wsMs = cleanNasaPowerValue(parameterMap.WS10M?.[mk], fillValue);
    const sw = cleanNasaPowerValue(parameterMap.ALLSKY_SFC_SW_DWN?.[mk], fillValue);
    return {
      month: MONTH_LABELS[idx],
      monthIndex: idx + 1,
      tempMeanC: t2m !== null ? Number(t2m.toFixed(2)) : null,
      tempMaxC: tMax !== null ? Number(tMax.toFixed(2)) : null,
      tempMinC: tMin !== null ? Number(tMin.toFixed(2)) : null,
      precipMmDay: pDay !== null ? Number(pDay.toFixed(2)) : null,
      precipMmMonth: pDay !== null ? Number((pDay * DAYS_IN_MONTH[idx]).toFixed(1)) : null,
      humidityPct: rh !== null ? Number(rh.toFixed(1)) : null,
      windSpeedKmh: wsMs !== null ? Number((wsMs * 3.6).toFixed(1)) : null,
      solarIrradianceKwhM2Day: sw !== null ? Number(sw.toFixed(2)) : null,
    };
  });

  const validTemps = monthly
    .map((m) => m.tempMeanC)
    .filter((x): x is number => x !== null);
  const seasonalAmplitudeC =
    validTemps.length >= 2
      ? Number((Math.max(...validTemps) - Math.min(...validTemps)).toFixed(2))
      : null;

  const annT2m = cleanNasaPowerValue(parameterMap.T2M?.ANN, fillValue);
  const annTMax = cleanNasaPowerValue(parameterMap.T2M_MAX?.ANN, fillValue);
  const annTMin = cleanNasaPowerValue(parameterMap.T2M_MIN?.ANN, fillValue);
  const annRh = cleanNasaPowerValue(parameterMap.RH2M?.ANN, fillValue);
  const annWsMs = cleanNasaPowerValue(parameterMap.WS10M?.ANN, fillValue);
  const annSw = cleanNasaPowerValue(parameterMap.ALLSKY_SFC_SW_DWN?.ANN, fillValue);

  const seasonDefs: Array<{
    season: 'DJF' | 'MAM' | 'JJA' | 'SON';
    label: string;
    indices: number[];
  }> = [
    { season: 'DJF', label: 'Dec–Feb', indices: [11, 0, 1] },
    { season: 'MAM', label: 'Mar–May', indices: [2, 3, 4] },
    { season: 'JJA', label: 'Jun–Aug', indices: [5, 6, 7] },
    { season: 'SON', label: 'Sep–Nov', indices: [8, 9, 10] },
  ];

  const seasonal: SeasonalClimatologySummary[] = seasonDefs.map((s) => {
    const pts = s.indices.map((i) => monthly[i]);
    return {
      season: s.season,
      label: s.label,
      meanTempC: avgOf(pts.map((p) => p.tempMeanC)),
      totalPrecipMm: sumOf(pts.map((p) => p.precipMmMonth)),
      meanHumidityPct: avgOf(pts.map((p) => p.humidityPct)),
      meanWindKmh: avgOf(pts.map((p) => p.windSpeedKmh)),
      meanSolarKwhM2Day: avgOf(pts.map((p) => p.solarIrradianceKwhM2Day)),
    };
  });

  return {
    annual: {
      tempMeanC: annT2m !== null ? Number(annT2m.toFixed(2)) : avgOf(monthly.map((m) => m.tempMeanC)),
      tempMaxC: annTMax !== null ? Number(annTMax.toFixed(2)) : avgOf(monthly.map((m) => m.tempMaxC)),
      tempMinC: annTMin !== null ? Number(annTMin.toFixed(2)) : avgOf(monthly.map((m) => m.tempMinC)),
      annualPrecipMm: sumOf(monthly.map((m) => m.precipMmMonth)),
      humidityPct: annRh !== null ? Number(annRh.toFixed(1)) : avgOf(monthly.map((m) => m.humidityPct)),
      windSpeedKmh:
        annWsMs !== null ? Number((annWsMs * 3.6).toFixed(1)) : avgOf(monthly.map((m) => m.windSpeedKmh)),
      solarIrradianceKwhM2Day:
        annSw !== null ? Number(annSw.toFixed(2)) : avgOf(monthly.map((m) => m.solarIrradianceKwhM2Day)),
      seasonalAmplitudeC,
    },
    monthly,
    seasonal,
  };
}

export async function fetchNasaPowerClimatology(
  latitude: number,
  longitude: number
): Promise<ClimateClimatologyResponse> {
  const lat = Math.max(-90, Math.min(90, latitude));
  const lon = Math.max(-180, Math.min(180, longitude));
  const key = `nasa-power-clim:${lat.toFixed(2)}:${lon.toFixed(2)}`;

  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      const emptyAnnual: ClimateClimatologyResponse['annual'] = {
        tempMeanC: null,
        tempMaxC: null,
        tempMinC: null,
        annualPrecipMm: null,
        humidityPct: null,
        windSpeedKmh: null,
        solarIrradianceKwhM2Day: null,
        seasonalAmplitudeC: null,
      };
      try {
        const params = 'T2M,T2M_MAX,T2M_MIN,PRECTOTCORR,RH2M,WS10M,ALLSKY_SFC_SW_DWN';
        const url = `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=${params}&community=RE&longitude=${lon.toFixed(
          4
        )}&latitude=${lat.toFixed(4)}&format=JSON`;
        const res = await fetchWithRetry(url, { timeoutMs: 12000, retries: 1 });
        if (!res.ok) {
          return {
            latitude: lat,
            longitude: lon,
            elevation: null,
            periodRange: 'Unavailable',
            sources: ['NASA POWER'],
            annual: emptyAnnual,
            monthly: [] as MonthlyClimatologyPoint[],
            seasonal: [] as SeasonalClimatologySummary[],
            status: {
              provider: 'open_meteo' as const,
              label: 'NASA POWER Climatology',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `NASA POWER returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          geometry?: { coordinates?: number[] };
          header?: { range?: string; fill_value?: number; sources?: string[] };
          properties?: { parameter?: Record<string, Record<string, number>> };
        };
        const paramMap = json.properties?.parameter ?? {};
        const fillVal =
          typeof json.header?.fill_value === 'number' ? json.header.fill_value : -999;
        const elevRaw = json.geometry?.coordinates?.[2];
        const elevation = typeof elevRaw === 'number' && Number.isFinite(elevRaw) ? Math.round(elevRaw) : null;
        const agg = aggregateNasaPowerClimatology(paramMap, fillVal);
        const sources = Array.isArray(json.header?.sources) && json.header!.sources!.length > 0
          ? json.header!.sources!
          : ['NASA POWER / MERRA-2'];
        const periodRange =
          json.header?.range ?? '25-year Monthly & Annual Climatology';

        return {
          latitude: Number(lat.toFixed(4)),
          longitude: Number(lon.toFixed(4)),
          elevation,
          periodRange,
          sources,
          annual: agg.annual,
          monthly: agg.monthly,
          seasonal: agg.seasonal,
          status: {
            provider: 'open_meteo' as const,
            label: 'NASA POWER Climatology',
            status: (agg.monthly.some((m) => m.tempMeanC !== null) ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: agg.monthly.length,
            latencyMs: Date.now() - start,
            message: `Retrieved ${periodRange} (${sources.join(', ')})`,
          },
        };
      } catch (err) {
        return {
          latitude: lat,
          longitude: lon,
          elevation: null,
          periodRange: 'Unavailable',
          sources: ['NASA POWER'],
          annual: emptyAnnual,
          monthly: [] as MonthlyClimatologyPoint[],
          seasonal: [] as SeasonalClimatologySummary[],
          status: {
            provider: 'open_meteo' as const,
            label: 'NASA POWER Climatology',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'NASA POWER request failed',
          },
        };
      }
    },
    6 * 60 * 60 * 1000,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchSurroundingTerrain(
  latitude: number,
  longitude: number,
  radiusDeg = 0.5
): Promise<TerrainProfileResponse> {
  const lat = Math.max(-88, Math.min(88, latitude));
  const lon = Math.max(-180, Math.min(180, longitude));
  const radius = Math.max(0.1, Math.min(2.0, Number(radiusDeg.toFixed(2))));
  const key = `dem-terrain:${lat.toFixed(2)}:${lon.toFixed(2)}:${radius}`;

  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      const offsets = [-radius, -radius / 2, 0, radius / 2, radius];
      const coords: Array<{ lat: number; lon: number }> = [];
      for (const dLat of offsets) {
        for (const dLon of offsets) {
          const sLat = Math.max(-89.9, Math.min(89.9, lat + dLat));
          let sLon = lon + dLon;
          if (sLon > 180) sLon -= 360;
          if (sLon < -180) sLon += 360;
          coords.push({
            lat: Number(sLat.toFixed(4)),
            lon: Number(sLon.toFixed(4)),
          });
        }
      }

      try {
        const lats = coords.map((c) => c.lat).join(',');
        const lons = coords.map((c) => c.lon).join(',');
        const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
        const res = await fetchWithRetry(url, { timeoutMs: 8000, retries: 1 });
        if (!res.ok) {
          return {
            centerElevationM: null,
            minElevationM: null,
            maxElevationM: null,
            reliefM: null,
            radiusDeg: radius,
            samples: [] as TerrainSample[],
            status: {
              provider: 'open_meteo' as const,
              label: 'Open-Meteo DEM Elevation',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Elevation API returned HTTP ${res.status}`,
            },
          };
        }
        const json = (await res.json()) as { elevation?: Array<number | null> };
        const elevArr = Array.isArray(json.elevation) ? json.elevation : [];
        const samples: TerrainSample[] = coords.map((c, idx) => ({
          lat: c.lat,
          lon: c.lon,
          elevationM:
            typeof elevArr[idx] === 'number' && Number.isFinite(elevArr[idx])
              ? Math.round(elevArr[idx]!)
              : null,
        }));
        const centerElevationM = samples[12]?.elevationM ?? null;
        const valid = samples
          .map((s) => s.elevationM)
          .filter((v): v is number => v !== null);
        const minElevationM = valid.length ? Math.min(...valid) : null;
        const maxElevationM = valid.length ? Math.max(...valid) : null;
        const reliefM =
          minElevationM !== null && maxElevationM !== null
            ? maxElevationM - minElevationM
            : null;

        return {
          centerElevationM,
          minElevationM,
          maxElevationM,
          reliefM,
          radiusDeg: radius,
          samples,
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo DEM Elevation',
            status: (valid.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: valid.length,
            latencyMs: Date.now() - start,
            message: `Sampled ${valid.length}/25 elevation points (±${radius.toFixed(2)}° grid)`,
          },
        };
      } catch (err) {
        return {
          centerElevationM: null,
          minElevationM: null,
          maxElevationM: null,
          reliefM: null,
          radiusDeg: radius,
          samples: [] as TerrainSample[],
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo DEM Elevation',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Elevation request failed',
          },
        };
      }
    },
    6 * 60 * 60 * 1000,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}


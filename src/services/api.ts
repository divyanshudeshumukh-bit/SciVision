import type {
  AppSettings,
  ClimatePoint,
  ExoplanetRecord,
  GeoLocationResult,
  GlobalGridResponse,
  HealthResponse,
  LiveWeatherResponse,
  ProviderStatus,
  RadarResponse,
  ResearchResponse,
  SatelliteFeedResponse,
  ScientificPaper,
} from '../types/scivision';

function resolveBaseUrl(externalUrl?: string): string {
  const trimmed = (externalUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Ignore malformed custom URL and fall back to relative /api
  }
  return '';
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number; externalBaseUrl?: string } = {}
): Promise<T> {
  const { timeoutMs = 35000, externalBaseUrl, ...init } = options;
  const base = resolveBaseUrl(externalBaseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`Server returned unexpected non-JSON response (HTTP ${res.status})`);
    }
    if (!res.ok) {
      const msg =
        json && typeof json === 'object' && 'error' in json
          ? String((json as { error: unknown }).error)
          : `Request failed with HTTP ${res.status}`;
      throw new Error(msg);
    }
    return json as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out while waiting for scientific data providers.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkBackendHealth(
  externalBaseUrl?: string
): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health', {
    method: 'GET',
    timeoutMs: 8000,
    externalBaseUrl,
  });
}

export async function runUniversalResearch(
  query: string,
  settings: AppSettings
): Promise<ResearchResponse> {
  return requestJson<ResearchResponse>('/api/research', {
    method: 'POST',
    timeoutMs: 45000,
    externalBaseUrl: settings.externalFastApiUrl,
    body: JSON.stringify({
      query,
      providers: settings.providers,
    }),
  });
}

export async function searchLiveReferences(
  query: string,
  externalBaseUrl?: string
): Promise<{
  query: string;
  papers: ScientificPaper[];
  providerStatuses: ProviderStatus[];
}> {
  return requestJson(
    `/api/references/search?q=${encodeURIComponent(query)}`,
    {
      method: 'GET',
      timeoutMs: 25000,
      externalBaseUrl,
    }
  );
}

export async function fetchExoplanetCatalog(
  params: { limit?: number; method?: string; search?: string },
  externalBaseUrl?: string
): Promise<{ exoplanets: ExoplanetRecord[]; status: ProviderStatus }> {
  const sp = new URLSearchParams();
  if (params.limit) sp.set('limit', String(params.limit));
  if (params.method && params.method !== 'All') sp.set('method', params.method);
  if (params.search?.trim()) sp.set('q', params.search.trim());
  return requestJson(`/api/space/exoplanets?${sp.toString()}`, {
    method: 'GET',
    timeoutMs: 20000,
    externalBaseUrl,
  });
}

export async function fetchClimateSeries(
  params: {
    lat: number;
    lon: number;
    startYear: number;
    endYear: number;
    granularity: 'annual' | 'monthly';
  },
  externalBaseUrl?: string
): Promise<{ points: ClimatePoint[]; status: ProviderStatus; elevation?: number }> {
  const sp = new URLSearchParams({
    lat: String(params.lat),
    lon: String(params.lon),
    startYear: String(params.startYear),
    endYear: String(params.endYear),
    granularity: params.granularity,
  });
  return requestJson(`/api/climate/timeseries?${sp.toString()}`, {
    method: 'GET',
    timeoutMs: 25000,
    externalBaseUrl,
  });
}

export async function searchClimateLocations(
  query: string,
  externalBaseUrl?: string
): Promise<{ results: GeoLocationResult[]; status: ProviderStatus }> {
  return requestJson(`/api/climate/geocode?q=${encodeURIComponent(query)}`, {
    method: 'GET',
    timeoutMs: 12000,
    externalBaseUrl,
  });
}

export async function fetchLiveWeather(
  lat: number,
  lon: number,
  externalBaseUrl?: string
): Promise<LiveWeatherResponse> {
  return requestJson(
    `/api/climate/live?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
    {
      method: 'GET',
      timeoutMs: 15000,
      externalBaseUrl,
    }
  );
}

export async function fetchGlobalClimateGrid(
  externalBaseUrl?: string
): Promise<GlobalGridResponse> {
  return requestJson('/api/climate/global-grid', {
    method: 'GET',
    timeoutMs: 18000,
    externalBaseUrl,
  });
}

export async function fetchRadarMetadata(
  externalBaseUrl?: string
): Promise<RadarResponse> {
  return requestJson('/api/climate/radar', {
    method: 'GET',
    timeoutMs: 12000,
    externalBaseUrl,
  });
}

export async function fetchSatelliteFeed(
  externalBaseUrl?: string
): Promise<SatelliteFeedResponse> {
  return requestJson('/api/climate/satellite', {
    method: 'GET',
    timeoutMs: 18000,
    externalBaseUrl,
  });
}

export function formatPaperApa(p: ScientificPaper): string {
  const authors = p.authors.length ? p.authors.join(', ') : 'Authors unavailable';
  const year = p.year ?? 'n.d.';
  const title = p.title.trim().replace(/\.+$/, '');
  const journal = (p.journal || 'Unknown source').trim().replace(/\.+$/, '');
  const doiPart = p.doi ? ` https://doi.org/${p.doi}` : p.url ? ` ${p.url}` : '';
  return `${authors} (${year}). ${title}. ${journal}.${doiPart}`;
}

export function formatPaperBibtex(p: ScientificPaper): string {
  const sanitize = (val: string) => val.replace(/[{}\\]/g, '');
  const key = p.id.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 32) || 'scivision_ref';
  return `@article{${key},\n  title={${sanitize(p.title)}},\n  author={${sanitize(
    p.authors.join(' and ') || 'Authors unavailable'
  )}},\n  journal={${sanitize(p.journal || 'Unknown source')}},\n  year={${p.year ?? ''}},\n  ${
    p.doi ? `doi={${sanitize(p.doi)}}` : `url={${sanitize(p.url)}}`
  }\n}`;
}

export function exportRowsToCsv(
  filename: string,
  columns: { key: string; label: string }[],
  rows: Record<string, string | number | null>[]
) {
  const escapeCell = (val: unknown) => {
    const raw = val === null || val === undefined ? '' : String(val);
    const safe =
      typeof val === 'string' && /^[=+@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = columns.map((c) => escapeCell(c.label)).join(',');
  const body = rows
    .map((r) => columns.map((c) => escapeCell(r[c.key])).join(','))
    .join('\n');
  const blob = new Blob([[header, body].join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Database,
  Download,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  exportRowsToCsv,
  fetchClimateSeries,
  fetchGlobalClimateGrid,
  fetchLiveWeather,
  fetchRadarMetadata,
  fetchSatelliteFeed,
  searchClimateLocations,
} from '../services/api';
import type {
  ClimatePoint,
  DynamicChartSpec,
  GeoLocationResult,
  GlobalGridSample,
  HourlyWeatherPoint,
  LiveWeatherSnapshot,
  ProviderStatus,
  RadarMetadata,
  SatelliteFeedResponse,
  SavedDatasetRecord,
} from '../types/scivision';
import {
  formatCompassBearing,
  formatUtcShort,
  isDataStale,
  type ClimateLayerId,
} from '../utils/climateAdapters';
import { DynamicChartCard } from './DynamicChartCard';
import { GlobeErrorBoundary } from './GlobeErrorBoundary';
import { SatellitePanel } from './SatellitePanel';

const LazyEarthClimateGlobe = lazy(() => import('./EarthClimateGlobe'));

interface ClimateWorkspaceProps {
  externalFastApiUrl: string;
  onSaveDataset: (dataset: Omit<SavedDatasetRecord, 'savedAt'>) => void;
  onSaveChart: (chart: DynamicChartSpec, context?: string) => void;
}

const OBSERVATORIES = [
  { name: 'Pune, India', lat: 18.5204, lon: 73.8567 },
  { name: 'Mauna Loa, Hawaii (NOAA)', lat: 19.5362, lon: -155.5763 },
  { name: 'Svalbard, Arctic Circle', lat: 78.2232, lon: 15.6267 },
  { name: 'Cape Grim, Tasmania', lat: -40.683, lon: 144.689 },
  { name: 'Geneva, Switzerland', lat: 46.2044, lon: 6.1432 },
  { name: 'New Delhi, India', lat: 28.6139, lon: 77.209 },
];

const REFRESH_OPTIONS = [
  { label: 'Manual', value: 0 },
  { label: '5 min', value: 5 * 60 * 1000 },
  { label: '10 min', value: 10 * 60 * 1000 },
  { label: '15 min', value: 15 * 60 * 1000 },
];

export function ClimateWorkspace({
  externalFastApiUrl,
  onSaveDataset,
  onSaveChart,
}: ClimateWorkspaceProps) {
  const maxYear = new Date().getFullYear() - 1;

  // Selected location (any global coordinate via search, globe click, or preset)
  const [selectedLoc, setSelectedLoc] = useState<{
    name: string;
    lat: number;
    lon: number;
  }>(OBSERVATORIES[0]);

  // Global location search state
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<GeoLocationResult[]>([]);
  const [searching, setSearching] = useState(false);
  const searchReqRef = useRef(0);

  // 3D globe layer & radar timeline state
  const [activeLayer, setActiveLayer] = useState<ClimateLayerId>('temperature');
  const [globalGrid, setGlobalGrid] = useState<GlobalGridSample[]>([]);
  const [globalGridValidTime, setGlobalGridValidTime] = useState<string | null>(null);
  const [globalGridError, setGlobalGridError] = useState<string | null>(null);
  const [radar, setRadar] = useState<RadarMetadata | null>(null);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [radarFrameIndex, setRadarFrameIndex] = useState(0);
  const [radarPlaying, setRadarPlaying] = useState(false);

  // Live weather state for selected location (scoped by coordsKey to avoid cross-location mismatch)
  const [liveCurrent, setLiveCurrent] = useState<LiveWeatherSnapshot | null>(null);
  const [liveHourly, setLiveHourly] = useState<HourlyWeatherPoint[]>([]);
  const [liveStatus, setLiveStatus] = useState<ProviderStatus | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [hourlyTab, setHourlyTab] = useState<'temp' | 'wind' | 'precip'>('temp');

  // Satellite feed state
  const [satFeed, setSatFeed] = useState<SatelliteFeedResponse | null>(null);
  const [satLoading, setSatLoading] = useState(false);
  const [satError, setSatError] = useState<string | null>(null);

  // Auto-refresh & sync timestamp
  const [autoRefreshMs, setAutoRefreshMs] = useState<number>(10 * 60 * 1000);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Historical ERA5 reanalysis state
  const [startYear, setStartYear] = useState(1995);
  const [endYear, setEndYear] = useState(maxYear);
  const [granularity, setGranularity] = useState<'annual' | 'monthly'>('annual');
  const [points, setPoints] = useState<ClimatePoint[]>([]);
  const [eraStatus, setEraStatus] = useState<ProviderStatus | null>(null);
  const [elevation, setElevation] = useState<number | undefined>();
  const [eraLoading, setEraLoading] = useState(false);
  const [eraError, setEraError] = useState<string | null>(null);

  const eraReqRef = useRef(0);
  const liveReqRef = useRef(0);
  const satReqRef = useRef(0);
  const gridReqRef = useRef(0);
  const radarReqRef = useRef(0);
  const liveCoordsKeyRef = useRef('');
  const eraQueryKeyRef = useRef('');
  const searchAbortRef = useRef<AbortController | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  const eraAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      liveAbortRef.current?.abort();
      eraAbortRef.current?.abort();
    };
  }, []);

  // Synchronize 3D Earth layer selection with the hourly forecast chart tab
  const handleChangeLayer = useCallback((nextLayer: ClimateLayerId) => {
    setActiveLayer(nextLayer);
    if (nextLayer === 'temperature' || nextLayer === 'humidity') {
      setHourlyTab('temp');
    } else if (nextLayer === 'wind') {
      setHourlyTab('wind');
    } else if (nextLayer === 'cloud' || nextLayer === 'precipitation' || nextLayer === 'radar') {
      setHourlyTab('precip');
    }
  }, []);

  // Global location geocoding (debounced 320ms with cancellation)
  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const id = ++searchReqRef.current;
      setSearching(true);
      try {
        const res = await searchClimateLocations(q, externalFastApiUrl, controller.signal);
        if (id === searchReqRef.current) setSearchResults(res.results);
      } catch (err) {
        if (id === searchReqRef.current && !(err instanceof DOMException && err.name === 'AbortError')) {
          setSearchResults([]);
        }
      } finally {
        if (id === searchReqRef.current) setSearching(false);
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchText, externalFastApiUrl]);

  const loadLiveWeather = useCallback(
    async (lat: number, lon: number) => {
      liveAbortRef.current?.abort();
      const controller = new AbortController();
      liveAbortRef.current = controller;
      const id = ++liveReqRef.current;
      const coordsKey = `${lat.toFixed(3)}:${lon.toFixed(3)}`;
      const isNewLocation = liveCoordsKeyRef.current !== coordsKey;
      if (isNewLocation) {
        // Never show a previous location's readings under a newly selected location
        setLiveCurrent(null);
        setLiveHourly([]);
      }
      setLiveLoading(true);
      setLiveError(null);
      try {
        const res = await fetchLiveWeather(lat, lon, externalFastApiUrl, controller.signal);
        if (id !== liveReqRef.current) return;
        liveCoordsKeyRef.current = coordsKey;
        setLiveCurrent(res.current);
        setLiveHourly(res.hourly);
        setLiveStatus(res.status);
        setLastSyncedAt(new Date().toISOString());
        if (res.status.status === 'failed') {
          setLiveError(res.status.message || 'Open-Meteo live model request failed.');
        }
      } catch (err) {
        if (id !== liveReqRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setLiveError(
          err instanceof Error
            ? isNewLocation
              ? err.message
              : `Refresh failed (showing previous reading): ${err.message}`
            : 'Unable to fetch live model estimates.'
        );
      } finally {
        if (id === liveReqRef.current) setLiveLoading(false);
      }
    },
    [externalFastApiUrl]
  );

  const loadGlobalGridAndRadar = useCallback(async () => {
    const gId = ++gridReqRef.current;
    const rId = ++radarReqRef.current;
    void fetchGlobalClimateGrid(externalFastApiUrl)
      .then((res) => {
        if (gId !== gridReqRef.current) return;
        setGlobalGrid(res.samples);
        setGlobalGridValidTime(res.validTime);
        setGlobalGridError(null);
      })
      .catch((err) => {
        if (gId !== gridReqRef.current) return;
        setGlobalGridError(
          err instanceof Error
            ? `Grid refresh failed (retaining last valid overlay): ${err.message}`
            : 'Grid refresh failed; retaining last valid overlay.'
        );
      });
    void fetchRadarMetadata(externalFastApiUrl)
      .then((res) => {
        if (rId !== radarReqRef.current) return;
        setRadar(res.radar);
        setRadarError(null);
        if (res.radar) {
          const total = res.radar.past.length + res.radar.nowcast.length;
          if (total > 0) {
            setRadarFrameIndex((prev) =>
              prev >= total || prev === 0 ? Math.max(0, res.radar!.past.length - 1) : prev
            );
          } else {
            setRadarFrameIndex(0);
          }
        }
      })
      .catch((err) => {
        if (rId !== radarReqRef.current) return;
        setRadarError(
          err instanceof Error
            ? `Radar metadata refresh failed: ${err.message}`
            : 'Radar metadata refresh failed.'
        );
      });
  }, [externalFastApiUrl]);

  const loadSatellite = useCallback(async () => {
    const id = ++satReqRef.current;
    setSatLoading(true);
    setSatError(null);
    try {
      const res = await fetchSatelliteFeed(externalFastApiUrl);
      if (id !== satReqRef.current) return;
      setSatFeed(res);
    } catch (err) {
      if (id !== satReqRef.current) return;
      setSatError(err instanceof Error ? err.message : 'Unable to fetch satellite metadata.');
    } finally {
      if (id === satReqRef.current) setSatLoading(false);
    }
  }, [externalFastApiUrl]);

  const loadEraData = useCallback(async () => {
    eraAbortRef.current?.abort();
    const controller = new AbortController();
    eraAbortRef.current = controller;
    const id = ++eraReqRef.current;
    const queryKey = `${selectedLoc.lat.toFixed(3)}:${selectedLoc.lon.toFixed(3)}:${startYear}:${endYear}:${granularity}`;
    const isNewQuery = eraQueryKeyRef.current !== queryKey;
    if (isNewQuery) {
      setPoints([]);
      setElevation(undefined);
    }
    setEraLoading(true);
    setEraError(null);
    try {
      const res = await fetchClimateSeries(
        {
          lat: selectedLoc.lat,
          lon: selectedLoc.lon,
          startYear,
          endYear,
          granularity,
        },
        externalFastApiUrl,
        controller.signal
      );
      if (id !== eraReqRef.current) return;
      eraQueryKeyRef.current = queryKey;
      setPoints(res.points);
      setEraStatus(res.status);
      setElevation(res.elevation);
      if (res.status.status === 'failed') {
        setEraError(res.status.message || 'Open-Meteo ERA5 provider failed.');
      }
    } catch (err) {
      if (id !== eraReqRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setEraError(
        err instanceof Error
          ? isNewQuery
            ? err.message
            : `Refresh failed (showing previous archive series): ${err.message}`
          : 'Unable to fetch ERA5 archive data.'
      );
    } finally {
      if (id === eraReqRef.current) setEraLoading(false);
    }
  }, [selectedLoc.lat, selectedLoc.lon, startYear, endYear, granularity, externalFastApiUrl]);

  // Initial load for global grid, radar, and satellite
  useEffect(() => {
    void loadGlobalGridAndRadar();
    void loadSatellite();
  }, [loadGlobalGridAndRadar, loadSatellite]);

  // Reload live weather & ERA5 when selected location changes
  useEffect(() => {
    void loadLiveWeather(selectedLoc.lat, selectedLoc.lon);
  }, [selectedLoc.lat, selectedLoc.lon, loadLiveWeather]);

  useEffect(() => {
    void loadEraData();
  }, [loadEraData]);

  // Configurable auto-refresh for live weather, grid, radar, and satellite
  useEffect(() => {
    if (autoRefreshMs <= 0) return;
    const timer = window.setInterval(() => {
      void loadLiveWeather(selectedLoc.lat, selectedLoc.lon);
      void loadGlobalGridAndRadar();
      void loadSatellite();
    }, autoRefreshMs);
    return () => window.clearInterval(timer);
  }, [autoRefreshMs, selectedLoc.lat, selectedLoc.lon, loadLiveWeather, loadGlobalGridAndRadar, loadSatellite]);

  // Radar animation playback loop
  const totalRadarFrames = radar ? radar.past.length + radar.nowcast.length : 0;
  useEffect(() => {
    if (!radarPlaying || totalRadarFrames <= 1) return;
    const timer = window.setInterval(() => {
      setRadarFrameIndex((prev) => (prev + 1) % totalRadarFrames);
    }, 900);
    return () => window.clearInterval(timer);
  }, [radarPlaying, totalRadarFrames]);

  const handleSelectGlobeCoord = useCallback((lat: number, lon: number) => {
    setSelectedLoc({
      name: `Selected Point (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
      lat,
      lon,
    });
  }, []);

  const handleSelectSearchResult = (loc: GeoLocationResult) => {
    const label = [loc.name, loc.admin1, loc.country].filter(Boolean).join(', ');
    setSelectedLoc({
      name: label,
      lat: loc.latitude,
      lon: loc.longitude,
    });
    setSearchText('');
    setSearchResults([]);
  };

  const handleRefreshAll = () => {
    void loadLiveWeather(selectedLoc.lat, selectedLoc.lon);
    void loadGlobalGridAndRadar();
    void loadSatellite();
    void loadEraData();
  };

  // Hourly forecast chart spec (kept distinct from ERA5 historical archive!)
  const hourlyChartData = liveHourly.slice(0, 36).map((h) => ({
    time: h.time.slice(11, 16),
    temperature2mC: h.temperature2mC,
    relativeHumidityPct: h.relativeHumidityPct,
    windSpeedKmh: h.windSpeedKmh,
    cloudCoverPct: h.cloudCoverPct,
    precipitationMm: h.precipitationMm,
  }));

  const hourlyChart: DynamicChartSpec =
    hourlyTab === 'temp'
      ? {
          id: `hourly-temp-${selectedLoc.lat}-${selectedLoc.lon}`,
          title: `${selectedLoc.name} — 36-Hour Forecast: Temperature & Humidity`,
          description: 'Numerical weather prediction hourly model output (UTC).',
          kind: 'line',
          xKey: 'time',
          xLabel: 'Hour (UTC)',
          yLabel: 'Value',
          series: [
            { key: 'temperature2mC', label: 'Temp (°C)', color: '#F59E0B', unit: '°C' },
            { key: 'relativeHumidityPct', label: 'Humidity (%)', color: '#60A5FA', unit: '%' },
          ],
          source: 'Open-Meteo NWP Forecast Model',
          data: hourlyChartData,
        }
      : hourlyTab === 'wind'
      ? {
          id: `hourly-wind-${selectedLoc.lat}-${selectedLoc.lon}`,
          title: `${selectedLoc.name} — 36-Hour Forecast: 10m Wind Speed`,
          description: 'Predicted 10-meter wind speed magnitude (km/h, UTC).',
          kind: 'area',
          xKey: 'time',
          xLabel: 'Hour (UTC)',
          yLabel: 'Wind Speed',
          yUnit: 'km/h',
          series: [{ key: 'windSpeedKmh', label: 'Wind (km/h)', color: '#22D3EE', unit: 'km/h' }],
          source: 'Open-Meteo NWP Forecast Model',
          data: hourlyChartData,
        }
      : {
          id: `hourly-precip-${selectedLoc.lat}-${selectedLoc.lon}`,
          title: `${selectedLoc.name} — 36-Hour Forecast: Cloud Cover & Precipitation`,
          description: 'Model cloud fraction (%) and hourly precipitation volume (mm).',
          kind: 'bar',
          xKey: 'time',
          xLabel: 'Hour (UTC)',
          yLabel: 'Amount',
          series: [
            { key: 'cloudCoverPct', label: 'Cloud Cover (%)', color: '#94A3B8', unit: '%' },
            { key: 'precipitationMm', label: 'Precip (mm)', color: '#2563EB', unit: 'mm' },
          ],
          source: 'Open-Meteo NWP Forecast Model',
          data: hourlyChartData,
        };

  // Historical ERA5 metrics
  const validMeans = points
    .map((p) => p.tempMeanC)
    .filter((v): v is number => typeof v === 'number');
  const avgMean = validMeans.length
    ? (validMeans.reduce((a, b) => a + b, 0) / validMeans.length).toFixed(2)
    : '—';
  const validPrecips = points
    .map((p) => p.precipitationMm)
    .filter((v): v is number => typeof v === 'number');
  const totalPrec = validPrecips.length
    ? validPrecips.reduce((acc, v) => acc + v, 0).toFixed(0)
    : '—';
  const firstMean = validMeans[0];
  const lastMean = validMeans[validMeans.length - 1];
  const delta =
    typeof firstMean === 'number' && typeof lastMean === 'number'
      ? `${lastMean - firstMean >= 0 ? '+' : ''}${(lastMean - firstMean).toFixed(2)}`
      : '—';

  const tempChart: DynamicChartSpec = {
    id: `climate-temp-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}-${granularity}`,
    title: `${selectedLoc.name} — Historical ERA5 Temperature`,
    description: `ERA5 reanalysis ${granularity} mean, max, and min near-surface air temperatures (${startYear}–${endYear}).`,
    kind: 'line',
    xKey: 'period',
    xLabel: granularity === 'annual' ? 'Year' : 'Month',
    yLabel: 'Temperature',
    yUnit: '°C',
    series: [
      { key: 'tempMaxC', label: 'Mean Daily Max (°C)', color: '#F59E0B', unit: '°C' },
      { key: 'tempMeanC', label: 'Mean Temp (°C)', color: '#22D3EE', unit: '°C' },
      { key: 'tempMinC', label: 'Mean Daily Min (°C)', color: '#60A5FA', unit: '°C' },
    ],
    source: 'Open-Meteo ERA5 Reanalysis Archive',
    data: points.map((p) => ({
      period: p.period,
      tempMeanC: p.tempMeanC,
      tempMaxC: p.tempMaxC,
      tempMinC: p.tempMinC,
    })),
  };

  const precipChart: DynamicChartSpec = {
    id: `climate-precip-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}-${granularity}`,
    title: `${selectedLoc.name} — Historical ERA5 Precipitation`,
    description: `Aggregated ERA5 reanalysis precipitation by ${granularity === 'annual' ? 'year' : 'month'}.`,
    kind: 'bar',
    xKey: 'period',
    xLabel: granularity === 'annual' ? 'Year' : 'Month',
    yLabel: 'Precipitation',
    yUnit: 'mm',
    series: [{ key: 'precipitationMm', label: 'Precipitation (mm)', color: '#14B8A6', unit: 'mm' }],
    source: 'Open-Meteo ERA5 Reanalysis Archive',
    data: points.map((p) => ({
      period: p.period,
      precipitationMm: p.precipitationMm,
    })),
  };

  const tableCols = [
    { key: 'period', label: granularity === 'annual' ? 'Year' : 'Month' },
    { key: 'tempMeanC', label: 'Mean (°C)' },
    { key: 'tempMaxC', label: 'Max (°C)' },
    { key: 'tempMinC', label: 'Min (°C)' },
    { key: 'precipitationMm', label: 'Precip (mm)' },
  ];
  const tableRows = points.map((p) => ({
    period: p.period,
    tempMeanC: p.tempMeanC,
    tempMaxC: p.tempMaxC,
    tempMinC: p.tempMinC,
    precipitationMm: p.precipitationMm,
  }));

  const liveStale = isDataStale(liveCurrent?.validTime, 45);

  return (
    <div className="flex flex-col gap-6 pb-12">
      {/* Header & global sync controls */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-dark-outline-variant pb-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] text-dark-primary">
            Earth & Climate Intelligence · Live Model · Radar · INSAT Satellite · ERA5 Archive
          </span>
          <h1 className="font-headline text-[30px] font-semibold text-dark-on-surface">
            Climate & Earth Workspace
          </h1>
          <p className="max-w-2xl font-body text-[13px] text-dark-on-surface-variant">
            Explore global weather-model estimates, composite radar reflectivity, live Indian geostationary satellite imagery, and multi-decade ERA5 reanalysis for any location on Earth.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container-low px-2.5 py-1.5 font-mono text-[11px] text-dark-on-surface-variant">
            <Clock className="h-3.5 w-3.5" />
            <select
              value={autoRefreshMs}
              onChange={(e) => setAutoRefreshMs(Number(e.target.value))}
              className="bg-transparent text-dark-on-surface focus:outline-none"
              aria-label="Auto-refresh interval"
            >
              {REFRESH_OPTIONS.map((o) => (
                <option key={o.value} value={o.value} className="bg-dark-surface-container">
                  Sync: {o.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={liveLoading || eraLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-label text-[12px] font-medium text-dark-on-surface hover:border-dark-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${liveLoading || eraLoading ? 'animate-spin' : ''}`} />
            <span>Refresh All</span>
          </button>
        </div>
      </div>

      {/* Global Location Search + Presets */}
      <div className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-dark-on-surface-variant" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search any global city, region, or station (e.g., Tokyo, Mumbai, Reykjavik, Nairobi)…"
              className="w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container py-2 pr-9 pl-9 font-body text-[12px] text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:border-dark-primary focus:outline-none"
            />
            {searching && (
              <Loader2 className="absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-dark-primary" />
            )}
            {searchResults.length > 0 && (
              <div className="absolute top-full right-0 left-0 z-30 mt-1 max-h-60 overflow-auto rounded-lg border border-dark-outline-variant bg-dark-surface-container shadow-xl">
                {searchResults.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectSearchResult(r)}
                    className="flex w-full items-center justify-between gap-2 border-b border-dark-outline-variant/60 px-3 py-2 text-left last:border-b-0 hover:bg-dark-surface-container-high"
                  >
                    <div>
                      <div className="font-body text-[12px] font-medium text-dark-on-surface">
                        {r.name}
                        {r.admin1 ? `, ${r.admin1}` : ''}
                      </div>
                      <div className="font-mono text-[10px] text-dark-on-surface-variant">
                        {r.country} · {r.timezone}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] tabular-nums text-dark-primary">
                      {r.latitude.toFixed(2)}°, {r.longitude.toFixed(2)}°
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {OBSERVATORIES.map((o) => {
              const active =
                Math.abs(o.lat - selectedLoc.lat) < 0.05 &&
                Math.abs(o.lon - selectedLoc.lon) < 0.05;
              return (
                <button
                  key={o.name}
                  type="button"
                  onClick={() => setSelectedLoc(o)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 font-label text-[11px] transition-colors ${
                    active
                      ? 'bg-dark-primary/18 text-dark-primary border border-dark-primary/40'
                      : 'border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {o.name.split(',')[0]}
                </button>
              );
            })}
          </div>
        </div>
        {lastSyncedAt && (
          <div className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            Last synced: {formatUtcShort(lastSyncedAt)} · Active target: {selectedLoc.name} (
            {selectedLoc.lat.toFixed(3)}°, {selectedLoc.lon.toFixed(3)}°)
          </div>
        )}
      </div>

      {/* Interactive 3D Earth Globe + Scientific Information Panel */}
      <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <GlobeErrorBoundary>
            <Suspense
              fallback={
                <div className="flex h-[520px] items-center justify-center gap-3 rounded-xl border border-dark-outline-variant bg-[#050912]">
                  <Loader2 className="h-6 w-6 animate-spin text-dark-primary" />
                  <span className="font-body text-[13px] text-dark-on-surface-variant">
                    Loading interactive 3D Earth climate model…
                  </span>
                </div>
              }
            >
              <LazyEarthClimateGlobe
                activeLayer={activeLayer}
                onChangeLayer={handleChangeLayer}
                globalGrid={globalGrid}
                globalGridValidTime={globalGridValidTime}
                radar={radar}
                radarFrameIndex={radarFrameIndex}
                onChangeRadarFrameIndex={setRadarFrameIndex}
                radarPlaying={radarPlaying}
                onToggleRadarPlaying={() => setRadarPlaying((v) => !v)}
                selectedLat={selectedLoc.lat}
                selectedLon={selectedLoc.lon}
                selectedLocationLabel={selectedLoc.name}
                onSelectLocation={handleSelectGlobeCoord}
              />
            </Suspense>
          </GlobeErrorBoundary>
          {(globalGridError || radarError) && (
            <div
              role="status"
              className="mt-2 flex flex-col gap-1 border-l-2 border-amber-500/60 bg-amber-950/20 px-3 py-2 font-mono text-[10.5px] text-amber-200"
            >
              {globalGridError && <span>{globalGridError}</span>}
              {radarError && <span>{radarError}</span>}
            </div>
          )}
        </div>

        {/* Scientific Information Panel (Synchronized with active 3D layer) */}
        <aside className="flex flex-col justify-between gap-4 border-t border-dark-outline-variant bg-dark-surface-container-low/70 p-5 xl:col-span-4 xl:border-t-0 xl:border-l">
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-dark-primary">
                  <MapPin className="h-3 w-3" />
                  <span>Current Model Conditions</span>
                </div>
                <h2 className="mt-0.5 font-title text-[16px] font-semibold text-dark-on-surface">
                  {selectedLoc.name}
                </h2>
                <div className="font-mono text-[11px] tabular-nums text-dark-on-surface-variant">
                  {selectedLoc.lat.toFixed(3)}°, {selectedLoc.lon.toFixed(3)}°
                  {liveCurrent?.elevation != null ? ` · ${liveCurrent.elevation} m` : ''}
                </div>
              </div>
              {liveLoading && <Loader2 className="h-4 w-4 animate-spin text-dark-primary" />}
            </div>

            <div className="border-l-2 border-dark-primary/40 bg-dark-surface-container/60 px-3 py-2 font-body text-[11px] leading-snug text-dark-on-surface-variant">
              <strong className="text-dark-on-surface">Model Estimate (~15-min timing):</strong>{' '}
              Open-Meteo numerical weather output — not a direct ground-station sensor.
            </div>

            {liveError && (
              <div
                role="alert"
                className="flex items-center gap-2 border-l-2 border-amber-500 bg-amber-950/25 px-3 py-2 text-[11px] text-amber-200"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{liveError}</span>
              </div>
            )}

            {liveCurrent ? (
              <>
                <div className="grid grid-cols-2 gap-px border border-dark-outline-variant bg-dark-outline-variant">
                  <div
                    className={`p-3 transition-colors ${
                      activeLayer === 'temperature'
                        ? 'bg-dark-surface-container-high ring-1 ring-inset ring-dark-primary/50'
                        : 'bg-dark-surface-container'
                    }`}
                  >
                    <span className="font-mono text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">
                      2m Air Temp
                    </span>
                    <div className="font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
                      {liveCurrent.temperature2mC ?? '—'}
                      <span className="ml-1 text-[11px] text-amber-400">°C</span>
                    </div>
                    <span className="font-mono text-[10px] text-dark-on-surface-variant">
                      Feels {liveCurrent.apparentTemperatureC ?? '—'}°C
                    </span>
                  </div>
                  <div
                    className={`p-3 transition-colors ${
                      activeLayer === 'humidity'
                        ? 'bg-dark-surface-container-high ring-1 ring-inset ring-dark-primary/50'
                        : 'bg-dark-surface-container'
                    }`}
                  >
                    <span className="font-mono text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">
                      Rel. Humidity
                    </span>
                    <div className="font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
                      {liveCurrent.relativeHumidityPct ?? '—'}
                      <span className="ml-1 text-[11px] text-dark-tertiary">%</span>
                    </div>
                    <span className="font-mono text-[10px] text-dark-on-surface-variant">
                      Dew pt {liveCurrent.dewPoint2mC ?? '—'}°C
                    </span>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 border-y border-dark-outline-variant py-3 font-mono text-[11px] tabular-nums">
                  <div>
                    <dt className="text-[10px] text-dark-on-surface-variant">Surface Pressure</dt>
                    <dd className="text-dark-on-surface">
                      {liveCurrent.surfacePressureHpa ?? '—'} hPa
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-dark-on-surface-variant">Sea-Level Pressure</dt>
                    <dd className="text-dark-on-surface">
                      {liveCurrent.pressureMslHpa ?? '—'} hPa
                    </dd>
                  </div>
                  <div
                    className={
                      activeLayer === 'wind' ? '-mx-1.5 rounded bg-dark-primary/10 px-1.5 py-0.5' : ''
                    }
                  >
                    <dt className={`text-[10px] ${activeLayer === 'wind' ? 'text-dark-primary' : 'text-dark-on-surface-variant'}`}>
                      10m Wind
                    </dt>
                    <dd className="text-dark-on-surface">
                      {liveCurrent.windSpeedKmh ?? '—'} km/h
                    </dd>
                  </div>
                  <div
                    className={
                      activeLayer === 'wind' ? '-mx-1.5 rounded bg-dark-primary/10 px-1.5 py-0.5' : ''
                    }
                  >
                    <dt className={`text-[10px] ${activeLayer === 'wind' ? 'text-dark-primary' : 'text-dark-on-surface-variant'}`}>
                      Direction / Gusts
                    </dt>
                    <dd className="text-dark-on-surface">
                      {formatCompassBearing(liveCurrent.windDirectionDeg)} ·{' '}
                      {liveCurrent.windGustsKmh ?? '—'}
                    </dd>
                  </div>
                  <div
                    className={
                      activeLayer === 'cloud' ? '-mx-1.5 rounded bg-dark-primary/10 px-1.5 py-0.5' : ''
                    }
                  >
                    <dt className={`text-[10px] ${activeLayer === 'cloud' ? 'text-dark-primary' : 'text-dark-on-surface-variant'}`}>
                      Model Cloud Cover
                    </dt>
                    <dd className="text-dark-on-surface">
                      {liveCurrent.cloudCoverPct ?? '—'} %
                    </dd>
                  </div>
                  <div
                    className={
                      activeLayer === 'precipitation' || activeLayer === 'radar'
                        ? '-mx-1.5 rounded bg-dark-primary/10 px-1.5 py-0.5'
                        : ''
                    }
                  >
                    <dt
                      className={`text-[10px] ${
                        activeLayer === 'precipitation' || activeLayer === 'radar'
                          ? 'text-dark-primary'
                          : 'text-dark-on-surface-variant'
                      }`}
                    >
                      Precip / Rain
                    </dt>
                    <dd className="text-dark-on-surface">
                      {liveCurrent.precipitationMm ?? '—'} / {liveCurrent.rainMm ?? '—'} mm
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-dark-on-surface-variant">Showers</dt>
                    <dd className="text-dark-on-surface">{liveCurrent.showersMm ?? '—'} mm</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-dark-on-surface-variant">Snowfall</dt>
                    <dd className="text-dark-on-surface">{liveCurrent.snowfallCm ?? '—'} cm</dd>
                  </div>
                </dl>

                <div className="flex flex-col gap-1 font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
                  <div className="flex justify-between">
                    <span>Valid time</span>
                    <span className={liveStale ? 'text-amber-300' : 'text-emerald-400'}>
                      {formatUtcShort(liveCurrent.validTime)}
                      {liveStale ? ' (Stale)' : ''}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Retrieved</span>
                    <span>{formatUtcShort(liveCurrent.retrievedAt)}</span>
                  </div>
                  {liveStatus?.cached && (
                    <div className="text-dark-primary">Served from short-term cache (2 min TTL)</div>
                  )}
                  {liveCurrent.missingFields.length > 0 && (
                    <div className="text-amber-300">
                      Missing upstream fields: {liveCurrent.missingFields.join(', ')}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="py-10 text-center font-body text-[12px] text-dark-on-surface-variant">
                {liveLoading ? 'Fetching live Open-Meteo model data…' : 'Select a location to inspect live conditions.'}
              </div>
            )}
          </div>

          <div className="border-t border-dark-outline-variant pt-2.5 font-mono text-[10px] text-dark-on-surface-variant">
            {radar
              ? `RainViewer: ${radar.past.length} past · ${radar.nowcast.length} nowcast frames`
              : 'RainViewer metadata loading…'}
          </div>
        </aside>
      </div>

      {/* Short-Term 36-Hour Model Forecast Series */}
      {hourlyChartData.length > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-mono text-[10px] text-dark-tertiary">
                Short-Term NWP Forecast · Distinct from Historical ERA5 & Radar Observations
              </span>
              <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
                Hourly Model Forecast
              </h2>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-dark-surface-container p-1">
              {(
                [
                  { id: 'temp', label: 'Temp & Humidity' },
                  { id: 'wind', label: 'Wind' },
                  { id: 'precip', label: 'Clouds & Precip' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setHourlyTab(t.id)}
                  className={`rounded-md px-3 py-1.5 font-label text-[11px] font-medium transition-colors ${
                    hourlyTab === t.id
                      ? 'bg-dark-surface-container-highest text-dark-primary'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <DynamicChartCard
            chart={hourlyChart}
            height={260}
            onSave={(c) => onSaveChart(c, `${selectedLoc.name} Forecast`)}
          />
        </section>
      )}

      {/* Dedicated Geostationary Satellite Panel (IMD INSAT-3D / 3DR) */}
      <SatellitePanel
        feed={satFeed}
        loading={satLoading}
        error={satError}
        onRefresh={() => void loadSatellite()}
      />

      {/* Historical ERA5 Reanalysis Section */}
      <section className="flex flex-col gap-5 border-t border-dark-outline-variant pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] text-dark-secondary">
              Historical Reanalysis · Open-Meteo ERA5 Archive
            </span>
            <h2 className="font-headline text-[24px] font-semibold text-dark-on-surface">
              Long-Term Climate Record: {selectedLoc.name}
            </h2>
            <p className="font-body text-[12px] text-dark-on-surface-variant">
              Multi-decade gridded ERA5 atmospheric reanalysis separated from live forecast and radar products.
            </p>
          </div>
        </div>

        {/* ERA5 Controls */}
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4 md:grid-cols-3">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-[11px] text-dark-on-surface-variant">Start Year</span>
            <input
              type="number"
              min={1950}
              max={endYear}
              value={startYear}
              onChange={(e) => setStartYear(Math.min(Number(e.target.value) || 1995, endYear))}
              className="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 font-mono text-[12px] tabular-nums text-dark-on-surface focus:border-dark-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-[11px] text-dark-on-surface-variant">End Year</span>
            <input
              type="number"
              min={startYear}
              max={maxYear}
              value={endYear}
              onChange={(e) =>
                setEndYear(Math.max(startYear, Math.min(maxYear, Number(e.target.value) || maxYear)))
              }
              className="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 font-mono text-[12px] tabular-nums text-dark-on-surface focus:border-dark-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-[11px] text-dark-on-surface-variant">Aggregation</span>
            <select
              value={granularity}
              onChange={(e) => setGranularity(e.target.value === 'monthly' ? 'monthly' : 'annual')}
              className="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 font-body text-[12px] text-dark-on-surface focus:border-dark-primary focus:outline-none"
            >
              <option value="annual">Annual Bins</option>
              <option value="monthly">Monthly Bins</option>
            </select>
          </label>
        </div>

        {/* ERA5 Hairline KPI Ledger */}
        <div className="grid grid-cols-2 divide-y divide-dark-outline-variant border border-dark-outline-variant bg-dark-surface-container/60 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Period Mean</span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {avgMean} <span className="text-[12px] text-dark-primary">°C</span>
            </div>
          </div>
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Start-to-End Δ</span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {delta} <span className="text-[12px] text-warning">°C</span>
            </div>
          </div>
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Cumulative Precip</span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {totalPrec} <span className="text-[12px] text-dark-secondary">mm</span>
            </div>
          </div>
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Grid Elevation</span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {typeof elevation === 'number' ? elevation : '—'}{' '}
              <span className="text-[12px] text-dark-on-surface-variant">m</span>
            </div>
          </div>
        </div>

        {eraError && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 font-body text-[13px] text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{eraError}</span>
          </div>
        )}

        {eraLoading ? (
          <div className="flex h-64 items-center justify-center gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low">
            <Loader2 className="h-6 w-6 animate-spin text-dark-primary" />
            <span className="font-body text-[13px] text-dark-on-surface-variant">
              Fetching historical ERA5 archive records…
            </span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <DynamicChartCard
                chart={tempChart}
                height={300}
                onSave={(c) => onSaveChart(c, selectedLoc.name)}
              />
              <DynamicChartCard
                chart={precipChart}
                height={300}
                onSave={(c) => onSaveChart(c, selectedLoc.name)}
              />
            </div>

            {tableRows.length > 0 && (
              <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-title text-[16px] font-semibold text-dark-on-surface">
                      Aggregated Historical Climate Table
                    </h3>
                    <span className="font-mono text-[11px] text-dark-on-surface-variant">
                      {eraStatus?.message ?? 'Open-Meteo ERA5'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onSaveDataset({
                          id: `climate-${selectedLoc.name}-${startYear}-${endYear}`,
                          title: `${selectedLoc.name} (${startYear}–${endYear})`,
                          source: 'Open-Meteo ERA5',
                          columns: tableCols,
                          rows: tableRows,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1.5 font-label text-[11px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
                    >
                      <Database className="h-3.5 w-3.5" />
                      <span>Save Dataset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportRowsToCsv(`climate-${startYear}-${endYear}`, tableCols, tableRows)
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1.5 font-label text-[11px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>CSV</span>
                    </button>
                  </div>
                </div>
                <div className="max-h-[300px] overflow-auto rounded-lg border border-dark-outline-variant">
                  <table className="w-full border-collapse text-left font-mono text-[12px] tabular-nums">
                    <thead className="sticky top-0 bg-dark-surface-container text-dark-on-surface-variant">
                      <tr>
                        {tableCols.map((c) => (
                          <th
                            key={c.key}
                            className="border-b border-dark-outline-variant px-3.5 py-2 font-medium"
                          >
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tableRows.map((r) => (
                        <tr
                          key={String(r.period)}
                          className="border-b border-dark-outline-variant/60 hover:bg-dark-surface-container/50"
                        >
                          {tableCols.map((c) => (
                            <td key={c.key} className="px-3.5 py-2 text-dark-on-surface">
                              {r[c.key as keyof typeof r] ?? '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </section>
    </div>
  );
}

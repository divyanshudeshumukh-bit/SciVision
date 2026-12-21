import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Clock,
  Compass,
  Database,
  Download,
  Info,
  Loader2,
  MapPin,
  Mountain,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  exportRowsToCsv,
  fetchClimateClimatology,
  fetchClimateExplanation,
  fetchClimateSeries,
  fetchClimateTerrain,
  fetchGlobalClimateGrid,
  fetchLiveWeather,
  fetchRadarMetadata,
  fetchSatelliteFeed,
  searchClimateLocations,
} from '../services/api';
import type {
  ClimateClimatologyResponse,
  ClimateExplanationResponse,
  ClimatePoint,
  DynamicChartSpec,
  GeoLocationResult,
  GlobalGridSample,
  HourlyWeatherPoint,
  LiveWeatherSnapshot,
  ProviderStatus,
  RadarFrame,
  RadarMetadata,
  SatelliteFeedResponse,
  SavedDatasetRecord,
  TerrainProfileResponse,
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

interface ActiveLocation {
  name: string;
  country?: string;
  admin1?: string;
  lat: number;
  lon: number;
  timezone?: string;
  elevation?: number | null;
  kind?: 'city' | 'region' | 'landmark' | 'coordinates';
  source?: 'open_meteo' | 'nominatim' | 'coordinates' | 'reference_region';
}

const QUICK_LOCATIONS: ActiveLocation[] = [
  { name: 'Yakutsk, Russia', country: 'Russia', admin1: 'Sakha', lat: 62.0311, lon: 129.7229, timezone: 'Asia/Yakutsk', kind: 'city' },
  { name: 'Delhi, India', country: 'India', admin1: 'Delhi', lat: 28.652, lon: 77.2315, timezone: 'Asia/Kolkata', kind: 'city' },
  { name: 'Mumbai, India', country: 'India', admin1: 'Maharashtra', lat: 19.0728, lon: 72.8826, timezone: 'Asia/Kolkata', kind: 'city' },
  { name: 'Tokyo, Japan', country: 'Japan', admin1: 'Tokyo', lat: 35.6895, lon: 139.6917, timezone: 'Asia/Tokyo', kind: 'city' },
  { name: 'Sahara Desert', country: 'North Africa', admin1: 'Subtropical Arid Belt', lat: 23.4162, lon: 12.6628, timezone: 'Africa/Tripoli', kind: 'region', source: 'reference_region' },
  { name: 'Himalayas', country: 'Nepal / South Asia', admin1: 'High Himalaya', lat: 28.5983, lon: 83.9311, timezone: 'Asia/Kathmandu', kind: 'landmark', source: 'reference_region' },
  { name: 'Arctic Circle', country: 'Polar Region', admin1: '66.56°N Latitude Band', lat: 66.5633, lon: 25.8473, timezone: 'UTC', kind: 'region', source: 'reference_region' },
  { name: 'Pune, India', country: 'India', admin1: 'Maharashtra', lat: 18.5204, lon: 73.8567, timezone: 'Asia/Kolkata', kind: 'city' },
];

const REFRESH_OPTIONS = [
  { label: 'Manual', value: 0 },
  { label: '5 min', value: 5 * 60 * 1000 },
  { label: '10 min', value: 10 * 60 * 1000 },
  { label: '15 min', value: 15 * 60 * 1000 },
];

function formatCoord(lat: number, lon: number): string {
  const latStr = `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(lon).toFixed(3)}°${lon >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lonStr}`;
}

export function ClimateWorkspace({
  externalFastApiUrl,
  onSaveDataset,
  onSaveChart,
}: ClimateWorkspaceProps) {
  const maxYear = new Date().getFullYear() - 1;

  // Selected location (any global coordinate via search, globe click, or preset)
  const [selectedLoc, setSelectedLoc] = useState<ActiveLocation>(QUICK_LOCATIONS[0]);
  const [flyTrigger, setFlyTrigger] = useState<string>('init');

  // Global location search & disambiguation state
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<GeoLocationResult[]>([]);
  const [searchStatusMsg, setSearchStatusMsg] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [disambiguateResults, setDisambiguateResults] = useState<GeoLocationResult[]>([]);
  const [searching, setSearching] = useState(false);
  const searchReqRef = useRef(0);

  // 3D globe layer & radar/IR timeline state
  const [activeLayer, setActiveLayer] = useState<ClimateLayerId>('temperature');
  const [globalGrid, setGlobalGrid] = useState<GlobalGridSample[]>([]);
  const [globalGridValidTime, setGlobalGridValidTime] = useState<string | null>(null);
  const [globalGridError, setGlobalGridError] = useState<string | null>(null);
  const [radar, setRadar] = useState<RadarMetadata | null>(null);
  const [irFrames, setIrFrames] = useState<RadarFrame[]>([]);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [radarFrameIndex, setRadarFrameIndex] = useState(0);
  const [radarPlaying, setRadarPlaying] = useState(false);

  // Live weather state for selected location
  const [liveCurrent, setLiveCurrent] = useState<LiveWeatherSnapshot | null>(null);
  const [liveHourly, setLiveHourly] = useState<HourlyWeatherPoint[]>([]);
  const [liveStatus, setLiveStatus] = useState<ProviderStatus | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [hourlyTab, setHourlyTab] = useState<'temp' | 'wind' | 'precip' | 'scatter'>('temp');

  // NASA POWER 25-year climatology state
  const [climatology, setClimatology] = useState<ClimateClimatologyResponse | null>(null);
  const [climLoading, setClimLoading] = useState(false);
  const [climError, setClimError] = useState<string | null>(null);

  // Open-Meteo DEM terrain elevation profile state
  const [terrain, setTerrain] = useState<TerrainProfileResponse | null>(null);
  const [terrainLoading, setTerrainLoading] = useState(false);

  // AI / Data-Grounded Scientific Explanation state
  const [explanation, setExplanation] = useState<ClimateExplanationResponse | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);

  // Inspected point banner from chart clicks
  const [inspectedPoint, setInspectedPoint] = useState<{
    chartId: string;
    data: Record<string, string | number | null>;
  } | null>(null);

  // Dataset table tab
  const [datasetTab, setDatasetTab] = useState<'hourly' | 'climatology' | 'era5'>('climatology');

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
  const climReqRef = useRef(0);
  const terrainReqRef = useRef(0);
  const explainReqRef = useRef(0);
  const satReqRef = useRef(0);
  const gridReqRef = useRef(0);
  const radarReqRef = useRef(0);
  const liveCoordsKeyRef = useRef('');
  const eraQueryKeyRef = useRef('');
  const searchAbortRef = useRef<AbortController | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  const climAbortRef = useRef<AbortController | null>(null);
  const terrainAbortRef = useRef<AbortController | null>(null);
  const eraAbortRef = useRef<AbortController | null>(null);
  const explainAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      liveAbortRef.current?.abort();
      climAbortRef.current?.abort();
      terrainAbortRef.current?.abort();
      eraAbortRef.current?.abort();
      explainAbortRef.current?.abort();
    };
  }, []);

  // Synchronize 3D Earth layer selection with the hourly forecast chart tab
  const handleChangeLayer = useCallback((nextLayer: ClimateLayerId) => {
    setActiveLayer(nextLayer);
    if (nextLayer === 'temperature' || nextLayer === 'humidity') {
      setHourlyTab('temp');
    } else if (nextLayer === 'wind') {
      setHourlyTab('wind');
    } else if (
      nextLayer === 'cloud' ||
      nextLayer === 'precipitation' ||
      nextLayer === 'radar' ||
      nextLayer === 'ir'
    ) {
      setHourlyTab('precip');
    }
  }, []);

  // Global location geocoding (debounced 300ms with cancellation)
  useEffect(() => {
    const q = searchText.trim();
    if (q.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearchStatusMsg(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const id = ++searchReqRef.current;
      setSearching(true);
      setSearchError(null);
      try {
        const res = await searchClimateLocations(q, externalFastApiUrl, controller.signal);
        if (id !== searchReqRef.current) return;
        setSearchResults(res.results);
        setSearchStatusMsg(res.status.message ?? null);
        if (res.results.length === 0) {
          setSearchError(`No geographic locations matched "${q}". Try a city name, region, landmark, or coordinates like "28.61, 77.21".`);
        }
      } catch (err) {
        if (id === searchReqRef.current && !(err instanceof DOMException && err.name === 'AbortError')) {
          setSearchResults([]);
          setSearchError(err instanceof Error ? err.message : 'Geocoding request failed.');
        }
      } finally {
        if (id === searchReqRef.current) setSearching(false);
      }
    }, 300);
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

  const loadClimatology = useCallback(
    async (lat: number, lon: number) => {
      climAbortRef.current?.abort();
      const controller = new AbortController();
      climAbortRef.current = controller;
      const id = ++climReqRef.current;
      setClimatology(null);
      setClimLoading(true);
      setClimError(null);
      try {
        const res = await fetchClimateClimatology(lat, lon, externalFastApiUrl, controller.signal);
        if (id !== climReqRef.current) return;
        setClimatology(res);
        if (res.status.status === 'failed') {
          setClimError(res.status.message || 'NASA POWER climatology failed.');
        }
      } catch (err) {
        if (id !== climReqRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setClimError(err instanceof Error ? err.message : 'Unable to fetch NASA POWER climatology.');
      } finally {
        if (id === climReqRef.current) setClimLoading(false);
      }
    },
    [externalFastApiUrl]
  );

  const loadTerrain = useCallback(
    async (lat: number, lon: number) => {
      terrainAbortRef.current?.abort();
      const controller = new AbortController();
      terrainAbortRef.current = controller;
      const id = ++terrainReqRef.current;
      setTerrain(null);
      setTerrainLoading(true);
      try {
        const res = await fetchClimateTerrain(lat, lon, 0.5, externalFastApiUrl, controller.signal);
        if (id !== terrainReqRef.current) return;
        setTerrain(res);
      } catch {
        // Non-critical terrain readout fails silently with honest null state
      } finally {
        if (id === terrainReqRef.current) setTerrainLoading(false);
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
        setIrFrames(res.satelliteIrFrames ?? []);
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

  // Reload live weather, climatology, terrain when selected location changes
  useEffect(() => {
    setInspectedPoint(null);
    setExplanation(null);
    void loadLiveWeather(selectedLoc.lat, selectedLoc.lon);
    void loadClimatology(selectedLoc.lat, selectedLoc.lon);
    void loadTerrain(selectedLoc.lat, selectedLoc.lon);
  }, [selectedLoc.lat, selectedLoc.lon, loadLiveWeather, loadClimatology, loadTerrain]);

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

  // Historical ERA5 summary & period comparison metrics
  const eraSummary = useMemo(() => {
    const validTempPts = points.filter((p): p is ClimatePoint & { tempMeanC: number } => typeof p.tempMeanC === 'number');
    const validPrecips = points.map((p) => p.precipitationMm).filter((v): v is number => typeof v === 'number');
    const meanTempC = validTempPts.length
      ? Number((validTempPts.reduce((a, b) => a + b.tempMeanC, 0) / validTempPts.length).toFixed(2))
      : null;
    const totalPrecipMm = validPrecips.length
      ? Number(validPrecips.reduce((a, b) => a + b, 0).toFixed(0))
      : null;
    const meanAnnualPrecipMm =
      validPrecips.length && granularity === 'annual'
        ? Number((validPrecips.reduce((a, b) => a + b, 0) / validPrecips.length).toFixed(0))
        : null;

    // Early vs Recent window comparison (5 or 10 steps for annual, 12 for monthly)
    const windowSize =
      granularity === 'annual'
        ? validTempPts.length >= 20
          ? 10
          : validTempPts.length >= 10
          ? 5
          : Math.max(1, Math.floor(validTempPts.length / 2))
        : Math.min(12, Math.max(1, Math.floor(validTempPts.length / 3)));

    const earlySlice = validTempPts.slice(0, windowSize);
    const lateSlice = validTempPts.slice(-windowSize);
    const firstPeriodMeanTempC = earlySlice.length
      ? Number((earlySlice.reduce((a, b) => a + b.tempMeanC, 0) / earlySlice.length).toFixed(2))
      : null;
    const lastPeriodMeanTempC = lateSlice.length
      ? Number((lateSlice.reduce((a, b) => a + b.tempMeanC, 0) / lateSlice.length).toFixed(2))
      : null;
    const tempDeltaC =
      firstPeriodMeanTempC !== null && lastPeriodMeanTempC !== null
        ? Number((lastPeriodMeanTempC - firstPeriodMeanTempC).toFixed(2))
        : null;

    let warmest: { period: string; temp: number } | null = null;
    let coolest: { period: string; temp: number } | null = null;
    for (const p of validTempPts) {
      if (!warmest || p.tempMeanC > warmest.temp) warmest = { period: p.period, temp: p.tempMeanC };
      if (!coolest || p.tempMeanC < coolest.temp) coolest = { period: p.period, temp: p.tempMeanC };
    }

    return {
      meanTempC,
      totalPrecipMm,
      meanAnnualPrecipMm,
      windowSize,
      firstPeriodMeanTempC,
      lastPeriodMeanTempC,
      tempDeltaC,
      earlyLabel: earlySlice.length
        ? `${earlySlice[0].period}–${earlySlice[earlySlice.length - 1].period}`
        : '—',
      lateLabel: lateSlice.length
        ? `${lateSlice[0].period}–${lateSlice[lateSlice.length - 1].period}`
        : '—',
      warmestPeriod: warmest?.period ?? null,
      warmestTempC: warmest?.temp ?? null,
      coolestPeriod: coolest?.period ?? null,
      coolestTempC: coolest?.temp ?? null,
    };
  }, [points, granularity]);

  const loadExplanation = useCallback(async () => {
    explainAbortRef.current?.abort();
    const controller = new AbortController();
    explainAbortRef.current = controller;
    const id = ++explainReqRef.current;
    setExplainLoading(true);
    setExplainError(null);
    try {
      const res = await fetchClimateExplanation(
        {
          location: {
            name: selectedLoc.name,
            country: selectedLoc.country,
            admin1: selectedLoc.admin1,
            latitude: selectedLoc.lat,
            longitude: selectedLoc.lon,
            elevation: terrain?.centerElevationM ?? liveCurrent?.elevation ?? elevation ?? selectedLoc.elevation ?? null,
            timezone: selectedLoc.timezone ?? 'UTC',
            kind: selectedLoc.kind,
          },
          current: liveCurrent,
          climatology,
          era5Summary: points.length
            ? {
                startYear,
                endYear,
                pointCount: points.length,
                meanTempC: eraSummary.meanTempC,
                firstPeriodMeanTempC: eraSummary.firstPeriodMeanTempC,
                lastPeriodMeanTempC: eraSummary.lastPeriodMeanTempC,
                tempDeltaC: eraSummary.tempDeltaC,
                meanAnnualPrecipMm: eraSummary.meanAnnualPrecipMm,
                warmestPeriod: eraSummary.warmestPeriod,
                warmestTempC: eraSummary.warmestTempC,
                coolestPeriod: eraSummary.coolestPeriod,
                coolestTempC: eraSummary.coolestTempC,
              }
            : null,
          terrain,
          activeCharts: [
            { id: 'hourly-forecast', title: 'Hourly Forecast', source: 'Open-Meteo NWP' },
            ...(climatology
              ? [{ id: 'climatology-monthly', title: '25-Year Monthly Climatology', source: 'NASA POWER' }]
              : []),
            ...(points.length
              ? [{ id: 'era5-historical', title: 'ERA5 Historical Record', source: 'Open-Meteo ERA5' }]
              : []),
          ],
        },
        externalFastApiUrl,
        controller.signal
      );
      if (id !== explainReqRef.current) return;
      setExplanation(res);
    } catch (err) {
      if (id !== explainReqRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      setExplainError(err instanceof Error ? err.message : 'Unable to generate explanation.');
    } finally {
      if (id === explainReqRef.current) setExplainLoading(false);
    }
  }, [
    selectedLoc,
    liveCurrent,
    climatology,
    terrain,
    elevation,
    points.length,
    startYear,
    endYear,
    eraSummary,
    externalFastApiUrl,
  ]);

  // Auto-generate grounded explanation once live/climatology/ERA5 settle for the active location
  useEffect(() => {
    if (liveLoading || climLoading || eraLoading) return;
    if (!liveCurrent && !climatology && points.length === 0) return;
    const timer = window.setTimeout(() => {
      void loadExplanation();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    selectedLoc.lat,
    selectedLoc.lon,
    liveLoading,
    climLoading,
    eraLoading,
    Boolean(liveCurrent),
    Boolean(climatology),
    points.length > 0,
    loadExplanation,
  ]);

  const handleSelectGlobeCoord = useCallback((lat: number, lon: number) => {
    setDisambiguateResults([]);
    setSelectedLoc({
      name: `Selected Point (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
      country: 'Globe Sample',
      lat,
      lon,
      timezone: 'UTC',
      kind: 'coordinates',
      source: 'coordinates',
    });
    setFlyTrigger(`globe-${Date.now()}`);
  }, []);

  const handleSelectSearchResult = (loc: GeoLocationResult) => {
    const label =
      loc.kind === 'coordinates'
        ? loc.name
        : [loc.name, loc.admin1, loc.country].filter((x, i, a) => Boolean(x) && a.indexOf(x) === i).join(', ');
    setSelectedLoc({
      name: label,
      country: loc.country,
      admin1: loc.admin1,
      lat: loc.latitude,
      lon: loc.longitude,
      timezone: loc.timezone,
      elevation: loc.elevation,
      kind: loc.kind,
      source: loc.source,
    });
    setFlyTrigger(`search-${loc.id}-${Date.now()}`);
    setSearchText('');
    setSearchResults([]);
    setDisambiguateResults([]);
    setSearchError(null);
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    if (q.length < 2) return;
    if (searchResults.length === 1) {
      handleSelectSearchResult(searchResults[0]);
      return;
    }
    if (searchResults.length > 1) {
      setDisambiguateResults(searchResults);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await searchClimateLocations(q, externalFastApiUrl);
      if (res.results.length === 1) {
        handleSelectSearchResult(res.results[0]);
      } else if (res.results.length > 1) {
        setSearchResults(res.results);
        setDisambiguateResults(res.results);
      } else {
        setSearchError(`No geographic locations matched "${q}".`);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Location search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleRefreshAll = () => {
    void loadLiveWeather(selectedLoc.lat, selectedLoc.lon);
    void loadClimatology(selectedLoc.lat, selectedLoc.lon);
    void loadTerrain(selectedLoc.lat, selectedLoc.lon);
    void loadGlobalGridAndRadar();
    void loadSatellite();
    void loadEraData();
  };

  const handleQuickRange = (years: number | 'full') => {
    if (years === 'full') {
      setStartYear(1950);
    } else {
      setStartYear(Math.max(1950, maxYear - years + 1));
    }
    setEndYear(maxYear);
  };

  const handleInspectPoint = useCallback(
    (point: Record<string, string | number | null>, chartId: string) => {
      setInspectedPoint({ chartId, data: point });
    },
    []
  );

  // Build Hourly chart data & spec
  const hourlyChartData = liveHourly.slice(0, 48).map((h) => ({
    time: `${h.time.slice(5, 10)} ${h.time.slice(11, 16)}`,
    temperature2mC: h.temperature2mC,
    relativeHumidityPct: h.relativeHumidityPct,
    windSpeedKmh: h.windSpeedKmh,
    cloudCoverPct: h.cloudCoverPct,
    precipitationMm: h.precipitationMm,
  }));

  const hourlyChart: DynamicChartSpec =
    hourlyTab === 'temp'
      ? {
          id: `hourly-temp-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
          title: `${selectedLoc.name} — 48-Hour Forecast: Temperature & Humidity`,
          description: 'Numerical weather prediction hourly model output (UTC).',
          kind: 'line',
          xKey: 'time',
          xLabel: 'UTC Time',
          yLabel: 'Value',
          provenance: 'NWP Forecast',
          dateRange: 'Next 48 hours',
          series: [
            { key: 'temperature2mC', label: 'Temp (°C)', color: '#F59E0B', unit: '°C' },
            { key: 'relativeHumidityPct', label: 'Humidity (%)', color: '#60A5FA', unit: '%' },
          ],
          source: 'Open-Meteo NWP Forecast Model',
          data: hourlyChartData,
        }
      : hourlyTab === 'wind'
      ? {
          id: `hourly-wind-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
          title: `${selectedLoc.name} — 48-Hour Forecast: 10m Wind Speed`,
          description: 'Predicted 10-meter wind speed magnitude (km/h, UTC).',
          kind: 'area',
          xKey: 'time',
          xLabel: 'UTC Time',
          yLabel: 'Wind Speed',
          yUnit: 'km/h',
          provenance: 'NWP Forecast',
          dateRange: 'Next 48 hours',
          series: [{ key: 'windSpeedKmh', label: 'Wind (km/h)', color: '#22D3EE', unit: 'km/h' }],
          source: 'Open-Meteo NWP Forecast Model',
          data: hourlyChartData,
        }
      : hourlyTab === 'scatter'
      ? {
          id: `hourly-scatter-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
          title: `${selectedLoc.name} — Temperature vs. Relative Humidity`,
          description: 'Relationship between predicted 2m temperature and relative humidity across the next 48 hours.',
          kind: 'scatter',
          xKey: 'temperature2mC',
          xLabel: 'Air Temperature',
          xUnit: '°C',
          yKey: 'relativeHumidityPct',
          yLabel: 'Relative Humidity',
          yUnit: '%',
          provenance: 'NWP Forecast',
          dateRange: 'Next 48 hours',
          series: [{ key: 'relativeHumidityPct', label: 'Hourly Points', color: '#22D3EE', unit: '%' }],
          source: 'Open-Meteo NWP Forecast Model',
          data: hourlyChartData.map((d) => ({
            name: d.time,
            temperature2mC: d.temperature2mC,
            relativeHumidityPct: d.relativeHumidityPct,
          })),
        }
      : {
          id: `hourly-precip-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
          title: `${selectedLoc.name} — 48-Hour Forecast: Cloud Cover & Precipitation`,
          description: 'Model cloud fraction (%) and hourly precipitation volume (mm).',
          kind: 'bar',
          xKey: 'time',
          xLabel: 'UTC Time',
          yLabel: 'Amount',
          provenance: 'NWP Forecast',
          dateRange: 'Next 48 hours',
          series: [
            { key: 'cloudCoverPct', label: 'Cloud Cover (%)', color: '#94A3B8', unit: '%' },
            { key: 'precipitationMm', label: 'Precip (mm)', color: '#2563EB', unit: 'mm' },
          ],
          source: 'Open-Meteo NWP Forecast Model',
          data: hourlyChartData,
        };

  // Build NASA POWER Climatology Charts
  const climTempChart: DynamicChartSpec = {
    id: `clim-temp-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
    title: 'Monthly Temperature Climatology (Max / Mean / Min)',
    description: '25-year average monthly surface air temperature envelope.',
    kind: 'line',
    xKey: 'month',
    xLabel: 'Month',
    yLabel: 'Temperature',
    yUnit: '°C',
    provenance: 'Climatology',
    dateRange: climatology?.periodRange ?? '2001–2025',
    series: [
      { key: 'tempMaxC', label: 'Monthly Max (°C)', color: '#F59E0B', unit: '°C' },
      { key: 'tempMeanC', label: 'Monthly Mean (°C)', color: '#22D3EE', unit: '°C' },
      { key: 'tempMinC', label: 'Monthly Min (°C)', color: '#60A5FA', unit: '°C' },
    ],
    source: 'NASA POWER (MERRA-2)',
    data: (climatology?.monthly ?? []).map((m) => ({
      month: m.month,
      tempMaxC: m.tempMaxC,
      tempMeanC: m.tempMeanC,
      tempMinC: m.tempMinC,
    })),
  };

  const climPrecipChart: DynamicChartSpec = {
    id: `clim-precip-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
    title: 'Monthly Rainfall & Relative Humidity',
    description: 'Estimated total monthly precipitation (mm) and mean relative humidity (%).',
    kind: 'bar',
    xKey: 'month',
    xLabel: 'Month',
    yLabel: 'mm / %',
    provenance: 'Climatology',
    dateRange: climatology?.periodRange ?? '2001–2025',
    series: [
      { key: 'precipMmMonth', label: 'Precipitation (mm/mo)', color: '#14B8A6', unit: 'mm' },
      { key: 'humidityPct', label: 'Humidity (%)', color: '#3B82F6', unit: '%' },
    ],
    source: 'NASA POWER (MERRA-2)',
    data: (climatology?.monthly ?? []).map((m) => ({
      month: m.month,
      precipMmMonth: m.precipMmMonth,
      humidityPct: m.humidityPct,
    })),
  };

  const climSolarChart: DynamicChartSpec = {
    id: `clim-solar-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
    title: 'All-Sky Surface Solar Irradiance',
    description: 'Mean daily incoming shortwave solar energy reaching the surface.',
    kind: 'area',
    xKey: 'month',
    xLabel: 'Month',
    yLabel: 'Solar Energy',
    yUnit: 'kWh/m²/day',
    provenance: 'Climatology',
    dateRange: climatology?.periodRange ?? '2001–2025',
    series: [
      { key: 'solarIrradianceKwhM2Day', label: 'Shortwave Irradiance (kWh/m²/day)', color: '#FBBF24', unit: 'kWh/m²/day' },
    ],
    source: 'NASA POWER (MERRA-2)',
    data: (climatology?.monthly ?? []).map((m) => ({
      month: m.month,
      solarIrradianceKwhM2Day: m.solarIrradianceKwhM2Day,
    })),
  };

  // Historical ERA5 Charts
  const tempChart: DynamicChartSpec = {
    id: `climate-temp-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}-${granularity}`,
    title: `${selectedLoc.name} — Historical ERA5 Temperature`,
    description: `ERA5 reanalysis ${granularity} mean, max, and min near-surface air temperatures (${startYear}–${endYear}).`,
    kind: 'line',
    xKey: 'period',
    xLabel: granularity === 'annual' ? 'Year' : 'Month',
    yLabel: 'Temperature',
    yUnit: '°C',
    provenance: 'ERA5 Reanalysis',
    dateRange: `${startYear}–${endYear}`,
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
    provenance: 'ERA5 Reanalysis',
    dateRange: `${startYear}–${endYear}`,
    series: [{ key: 'precipitationMm', label: 'Precipitation (mm)', color: '#14B8A6', unit: 'mm' }],
    source: 'Open-Meteo ERA5 Reanalysis Archive',
    data: points.map((p) => ({
      period: p.period,
      precipitationMm: p.precipitationMm,
    })),
  };

  // Active dataset table data
  const activeDataset = useMemo(() => {
    if (datasetTab === 'hourly') {
      return {
        id: `hourly-table-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
        title: `${selectedLoc.name} — 48-Hour Model Forecast`,
        source: 'Open-Meteo NWP Forecast Model',
        columns: [
          { key: 'time', label: 'Time (UTC)' },
          { key: 'temperature2mC', label: 'Temp (°C)' },
          { key: 'relativeHumidityPct', label: 'RH (%)' },
          { key: 'windSpeedKmh', label: 'Wind (km/h)' },
          { key: 'cloudCoverPct', label: 'Cloud (%)' },
          { key: 'precipitationMm', label: 'Precip (mm)' },
        ],
        rows: hourlyChartData,
      };
    }
    if (datasetTab === 'climatology') {
      return {
        id: `clim-table-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}`,
        title: `${selectedLoc.name} — 25-Year Monthly Climatology`,
        source: `NASA POWER (${climatology?.sources.join(', ') ?? 'MERRA-2'})`,
        columns: [
          { key: 'month', label: 'Month' },
          { key: 'tempMeanC', label: 'Mean (°C)' },
          { key: 'tempMaxC', label: 'Max (°C)' },
          { key: 'tempMinC', label: 'Min (°C)' },
          { key: 'precipMmMonth', label: 'Precip (mm/mo)' },
          { key: 'humidityPct', label: 'RH (%)' },
          { key: 'windSpeedKmh', label: 'Wind (km/h)' },
          { key: 'solarIrradianceKwhM2Day', label: 'Solar (kWh/m²/d)' },
        ],
        rows: (climatology?.monthly ?? []).map((m) => ({
          month: m.month,
          tempMeanC: m.tempMeanC,
          tempMaxC: m.tempMaxC,
          tempMinC: m.tempMinC,
          precipMmMonth: m.precipMmMonth,
          humidityPct: m.humidityPct,
          windSpeedKmh: m.windSpeedKmh,
          solarIrradianceKwhM2Day: m.solarIrradianceKwhM2Day,
        })),
      };
    }
    return {
      id: `era5-table-${selectedLoc.lat.toFixed(2)}-${selectedLoc.lon.toFixed(2)}-${granularity}`,
      title: `${selectedLoc.name} — ERA5 Historical (${startYear}–${endYear})`,
      source: eraStatus?.message ?? 'Open-Meteo ERA5 Reanalysis Archive',
      columns: [
        { key: 'period', label: granularity === 'annual' ? 'Year' : 'Month' },
        { key: 'tempMeanC', label: 'Mean (°C)' },
        { key: 'tempMaxC', label: 'Max (°C)' },
        { key: 'tempMinC', label: 'Min (°C)' },
        { key: 'precipitationMm', label: 'Precip (mm)' },
      ],
      rows: points.map((p) => ({
        period: p.period,
        tempMeanC: p.tempMeanC,
        tempMaxC: p.tempMaxC,
        tempMinC: p.tempMinC,
        precipitationMm: p.precipitationMm,
      })),
    };
  }, [datasetTab, selectedLoc, hourlyChartData, climatology, points, granularity, startYear, endYear, eraStatus]);

  const liveStale = isDataStale(liveCurrent?.validTime, 45);
  const displayElev = terrain?.centerElevationM ?? liveCurrent?.elevation ?? elevation ?? selectedLoc.elevation ?? null;

  return (
    <div className="flex flex-col gap-6 pb-12">
      {/* Header & global sync controls */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-dark-outline-variant pb-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] text-dark-primary">
            Earth & Climate Explorer · 3D Globe · NASA POWER · Open-Meteo ERA5 · INSAT Satellite
          </span>
          <h1 className="font-headline text-[30px] font-semibold text-dark-on-surface">
            Climate & Earth Workspace
          </h1>
          <p className="max-w-2xl font-body text-[13px] text-dark-on-surface-variant">
            Search any city, region, desert, mountain range, or coordinate pair to fly the 3D Earth there and explore live forecasts, 25-year climatology, terrain relief, multi-decade ERA5 records, and grounded scientific explanations.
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
            disabled={liveLoading || eraLoading || climLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-label text-[12px] font-medium text-dark-on-surface hover:border-dark-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${liveLoading || eraLoading || climLoading ? 'animate-spin' : ''}`} />
            <span>Refresh All</span>
          </button>
        </div>
      </div>

      {/* Intelligent Location Search + Disambiguation + Quick Explore Presets */}
      <div className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4">
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-dark-on-surface-variant" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                setDisambiguateResults([]);
              }}
              placeholder="Search city, region, landmark, or coordinates (e.g., Yakutsk, Sahara Desert, Himalayas, 28.61, 77.21)…"
              className="w-full rounded-lg border border-dark-outline-variant bg-dark-surface-container py-2 pr-9 pl-9 font-body text-[12px] text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:border-dark-primary focus:outline-none"
            />
            {searching && (
              <Loader2 className="absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-dark-primary" />
            )}
            {searchResults.length > 0 && disambiguateResults.length === 0 && (
              <div className="absolute top-full right-0 left-0 z-30 mt-1 max-h-64 overflow-auto rounded-lg border border-dark-outline-variant bg-dark-surface-container shadow-xl">
                {searchStatusMsg && (
                  <div className="border-b border-dark-outline-variant/60 px-3 py-1.5 font-mono text-[10px] text-dark-primary">
                    {searchStatusMsg}
                  </div>
                )}
                {searchResults.map((r) => (
                  <button
                    key={`${r.source}-${r.id}`}
                    type="button"
                    onClick={() => handleSelectSearchResult(r)}
                    className="flex w-full items-center justify-between gap-2 border-b border-dark-outline-variant/60 px-3 py-2 text-left last:border-b-0 hover:bg-dark-surface-container-high"
                  >
                    <div>
                      <div className="flex items-center gap-2 font-body text-[12px] font-medium text-dark-on-surface">
                        <span>
                          {r.name}
                          {r.admin1 ? `, ${r.admin1}` : ''}
                        </span>
                        {r.kind && r.kind !== 'city' && (
                          <span className="border border-dark-outline-variant px-1 py-0.5 font-mono text-[9px] uppercase text-dark-on-surface-variant">
                            {r.kind}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[10px] text-dark-on-surface-variant">
                        {r.country || 'Global'} · {r.timezone}
                        {r.elevation != null ? ` · ${Math.round(r.elevation)} m` : ''}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] tabular-nums text-dark-primary">
                      {formatCoord(r.latitude, r.longitude)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={searching || searchText.trim().length < 2}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dark-primary/50 bg-dark-primary-container/25 px-3.5 py-2 font-label text-[12px] font-medium text-dark-primary hover:bg-dark-primary-container/40 disabled:opacity-40"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Explore</span>
          </button>
        </form>

        {/* Explicit search error or disambiguation prompt */}
        {searchError && (
          <div className="flex items-center gap-2 border-l-2 border-amber-500/70 bg-amber-950/20 px-3 py-2 font-body text-[12px] text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}
        {disambiguateResults.length > 1 && (
          <div className="flex flex-col gap-2 border border-dark-primary/30 bg-dark-surface-container p-3">
            <div className="font-mono text-[10.5px] text-dark-primary">
              Multiple locations matched “{searchText.trim()}” — select the exact place to avoid confusion:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {disambiguateResults.map((r) => (
                <button
                  key={`dis-${r.source}-${r.id}`}
                  type="button"
                  onClick={() => handleSelectSearchResult(r)}
                  className="rounded border border-dark-outline-variant bg-dark-surface-container-low px-2.5 py-1 text-left font-mono text-[11px] text-dark-on-surface hover:border-dark-primary hover:text-dark-primary"
                >
                  {r.name}
                  {r.admin1 ? `, ${r.admin1}` : ''}
                  {r.country ? ` (${r.country})` : ''} · {r.latitude.toFixed(1)}°, {r.longitude.toFixed(1)}°
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quick Explore presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">
            Quick Explore:
          </span>
          {QUICK_LOCATIONS.map((o) => {
            const active =
              Math.abs(o.lat - selectedLoc.lat) < 0.05 &&
              Math.abs(o.lon - selectedLoc.lon) < 0.05;
            return (
              <button
                key={o.name}
                type="button"
                onClick={() => {
                  setDisambiguateResults([]);
                  setSelectedLoc(o);
                  setFlyTrigger(`preset-${o.name}-${Date.now()}`);
                }}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-label text-[11px] transition-colors ${
                  active
                    ? 'border border-dark-primary/40 bg-dark-primary/18 text-dark-primary'
                    : 'border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                {o.name.split(',')[0]}
              </button>
            );
          })}
        </div>

        {/* Active location metadata bar */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-dark-outline-variant/60 pt-2 font-mono text-[10.5px] text-dark-on-surface-variant tabular-nums">
          <span className="text-dark-on-surface font-semibold">{selectedLoc.name}</span>
          <span>{formatCoord(selectedLoc.lat, selectedLoc.lon)}</span>
          {selectedLoc.timezone && <span>TZ: {selectedLoc.timezone}</span>}
          <span>Elev: {displayElev !== null ? `${Math.round(displayElev)} m` : '—'}</span>
          {terrain?.reliefM != null && (
            <span>Relief: {Math.round(terrain.reliefM)} m (±{terrain.radiusDeg}°)</span>
          )}
          {lastSyncedAt && <span>Synced: {formatUtcShort(lastSyncedAt)}</span>}
        </div>
      </div>

      {/* Main Visual Stage: Interactive 3D Earth Globe + Synchronized Live Conditions & Terrain Relief */}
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
                irFrames={irFrames}
                radarFrameIndex={radarFrameIndex}
                onChangeRadarFrameIndex={setRadarFrameIndex}
                radarPlaying={radarPlaying}
                onToggleRadarPlaying={() => setRadarPlaying((v) => !v)}
                selectedLat={selectedLoc.lat}
                selectedLon={selectedLoc.lon}
                selectedLocationLabel={selectedLoc.name.split(',')[0]}
                liveTempC={liveCurrent?.temperature2mC ?? null}
                terrain={terrain}
                autoFlyTrigger={flyTrigger}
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

        {/* Synchronized Scientific Conditions & Terrain Sidebar */}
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
                  {formatCoord(selectedLoc.lat, selectedLoc.lon)}
                  {displayElev != null ? ` · ${Math.round(displayElev)} m` : ''}
                </div>
              </div>
              {liveLoading && <Loader2 className="h-4 w-4 animate-spin text-dark-primary" />}
            </div>

            <div className="border-l-2 border-dark-primary/40 bg-dark-surface-container/60 px-3 py-2 font-body text-[11px] leading-snug text-dark-on-surface-variant">
              <strong className="text-dark-on-surface">Model Estimate (~15-min timing):</strong>{' '}
              Click any metric below to switch the active 3D Earth layer.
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
                  <button
                    type="button"
                    onClick={() => handleChangeLayer('temperature')}
                    className={`p-3 text-left transition-colors ${
                      activeLayer === 'temperature'
                        ? 'bg-dark-surface-container-high ring-1 ring-inset ring-dark-primary/50'
                        : 'bg-dark-surface-container hover:bg-dark-surface-container-high/70'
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
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeLayer('humidity')}
                    className={`p-3 text-left transition-colors ${
                      activeLayer === 'humidity'
                        ? 'bg-dark-surface-container-high ring-1 ring-inset ring-dark-primary/50'
                        : 'bg-dark-surface-container hover:bg-dark-surface-container-high/70'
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
                  </button>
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
                  <button
                    type="button"
                    onClick={() => handleChangeLayer('wind')}
                    className={`-mx-1.5 rounded px-1.5 py-0.5 text-left transition-colors ${
                      activeLayer === 'wind' ? 'bg-dark-primary/10' : 'hover:bg-dark-surface-container'
                    }`}
                  >
                    <dt className={`text-[10px] ${activeLayer === 'wind' ? 'text-dark-primary' : 'text-dark-on-surface-variant'}`}>
                      10m Wind
                    </dt>
                    <dd className="text-dark-on-surface">
                      {liveCurrent.windSpeedKmh ?? '—'} km/h
                    </dd>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeLayer('wind')}
                    className={`-mx-1.5 rounded px-1.5 py-0.5 text-left transition-colors ${
                      activeLayer === 'wind' ? 'bg-dark-primary/10' : 'hover:bg-dark-surface-container'
                    }`}
                  >
                    <dt className={`text-[10px] ${activeLayer === 'wind' ? 'text-dark-primary' : 'text-dark-on-surface-variant'}`}>
                      Direction / Gusts
                    </dt>
                    <dd className="text-dark-on-surface">
                      {formatCompassBearing(liveCurrent.windDirectionDeg)} ·{' '}
                      {liveCurrent.windGustsKmh ?? '—'}
                    </dd>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeLayer('cloud')}
                    className={`-mx-1.5 rounded px-1.5 py-0.5 text-left transition-colors ${
                      activeLayer === 'cloud' ? 'bg-dark-primary/10' : 'hover:bg-dark-surface-container'
                    }`}
                  >
                    <dt className={`text-[10px] ${activeLayer === 'cloud' ? 'text-dark-primary' : 'text-dark-on-surface-variant'}`}>
                      Model Cloud Cover
                    </dt>
                    <dd className="text-dark-on-surface">
                      {liveCurrent.cloudCoverPct ?? '—'} %
                    </dd>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeLayer('precipitation')}
                    className={`-mx-1.5 rounded px-1.5 py-0.5 text-left transition-colors ${
                      activeLayer === 'precipitation' || activeLayer === 'radar'
                        ? 'bg-dark-primary/10'
                        : 'hover:bg-dark-surface-container'
                    }`}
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
                  </button>
                </dl>

                {/* Surrounding Terrain DEM Relief Mini-Matrix */}
                <div className="border border-dark-outline-variant bg-dark-surface-container/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-dark-primary">
                      <Mountain className="h-3 w-3" />
                      <span>Surrounding Terrain Relief</span>
                    </span>
                    {terrainLoading && <Loader2 className="h-3 w-3 animate-spin text-dark-primary" />}
                  </div>
                  {terrain && terrain.samples.length > 0 ? (
                    <>
                      <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums">
                        <div>
                          <div className="text-[9.5px] text-dark-on-surface-variant">Min</div>
                          <div className="text-dark-on-surface">
                            {terrain.minElevationM != null ? `${terrain.minElevationM} m` : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-dark-on-surface-variant">Center</div>
                          <div className="text-dark-primary">
                            {terrain.centerElevationM != null ? `${terrain.centerElevationM} m` : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-dark-on-surface-variant">Max / Δ</div>
                          <div className="text-dark-on-surface">
                            {terrain.maxElevationM != null ? `${terrain.maxElevationM} m` : '—'}
                            {terrain.reliefM != null ? ` (${terrain.reliefM} m)` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-5 gap-0.5" title={`5×5 DEM elevation grid (±${terrain.radiusDeg}°)`}>
                        {terrain.samples.map((s, idx) => {
                          const min = terrain.minElevationM ?? 0;
                          const range = Math.max(1, (terrain.maxElevationM ?? min + 1) - min);
                          const norm = s.elevationM !== null ? (s.elevationM - min) / range : 0;
                          const bg =
                            idx === 12
                              ? '#22d3ee'
                              : `rgba(56, 189, 248, ${(0.12 + norm * 0.72).toFixed(2)})`;
                          return (
                            <div
                              key={`${s.lat}-${s.lon}`}
                              className="h-3.5"
                              style={{ backgroundColor: bg }}
                              title={`${s.lat.toFixed(2)}°, ${s.lon.toFixed(2)}°: ${s.elevationM ?? 'n/a'} m`}
                            />
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <p className="mt-1.5 font-mono text-[10px] text-dark-on-surface-variant">
                      {terrainLoading ? 'Sampling 5×5 DEM grid…' : 'DEM elevation grid unavailable.'}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1 font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
                  <div className="flex justify-between">
                    <span>Valid time</span>
                    <span className={liveStale ? 'text-amber-300' : 'text-emerald-400'}>
                      {formatUtcShort(liveCurrent.validTime)}
                      {liveStale ? ' (Stale)' : ''}
                    </span>
                  </div>
                  {liveStatus?.cached && (
                    <div className="text-dark-primary">Short-term cache (2 min TTL)</div>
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
              ? `RainViewer: ${radar.past.length} past · ${radar.nowcast.length} nowcast · ${irFrames.length} IR`
              : 'RainViewer metadata loading…'}
          </div>
        </aside>
      </div>

      {/* Point inspection bar (shown when user clicks a chart point) */}
      {inspectedPoint && (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-dark-primary/40 bg-dark-primary-container/10 px-4 py-2 font-mono text-[11px] text-dark-on-surface">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-dark-primary">Inspected Point:</span>
            {Object.entries(inspectedPoint.data)
              .slice(0, 6)
              .map(([k, v]) => (
                <span key={k} className="tabular-nums">
                  <span className="text-dark-on-surface-variant">{k}:</span>{' '}
                  <span>{v === null ? '—' : String(v)}</span>
                </span>
              ))}
          </div>
          <button
            type="button"
            onClick={() => setInspectedPoint(null)}
            className="text-[10px] text-dark-on-surface-variant hover:text-dark-on-surface"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Short-Term 48-Hour Model Forecast Series */}
      {hourlyChartData.length > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-mono text-[10px] text-dark-tertiary">
                Short-Term NWP Forecast · Distinct from Climatology & ERA5 Reanalysis
              </span>
              <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
                Hourly Model Forecast (Next 48 Hours)
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-dark-surface-container p-1">
              {(
                [
                  { id: 'temp', label: 'Temp & Humidity' },
                  { id: 'wind', label: 'Wind' },
                  { id: 'precip', label: 'Clouds & Precip' },
                  { id: 'scatter', label: 'Temp vs Humidity' },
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
            height={270}
            onSave={(c) => onSaveChart(c, `${selectedLoc.name} Forecast`)}
            onInspectPoint={handleInspectPoint}
          />
        </section>
      )}

      {/* NASA POWER 25-Year Monthly Climatology & Seasonality */}
      <section className="flex flex-col gap-4 border-t border-dark-outline-variant pt-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-amber-400">
              <Sun className="h-3.5 w-3.5" />
              <span>NASA POWER Climatology · {climatology?.sources.join(', ') ?? 'MERRA-2'}</span>
            </span>
            <h2 className="font-headline text-[24px] font-semibold text-dark-on-surface">
              25-Year Monthly & Seasonal Profile
            </h2>
            <p className="font-body text-[12px] text-dark-on-surface-variant">
              {climatology?.periodRange ?? 'Long-term monthly averages (temperature, precipitation, humidity, wind, and surface solar radiation).'}
            </p>
          </div>
        </div>

        {climError && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 font-body text-[13px] text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{climError}</span>
          </div>
        )}

        {climLoading ? (
          <div className="flex h-52 items-center justify-center gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low">
            <Loader2 className="h-5 w-5 animate-spin text-dark-primary" />
            <span className="font-body text-[13px] text-dark-on-surface-variant">
              Retrieving NASA POWER 25-year climatology…
            </span>
          </div>
        ) : climatology && climatology.monthly.length > 0 ? (
          <>
            {/* Annual Summary Hairline Ledger */}
            <div className="grid grid-cols-2 divide-y divide-dark-outline-variant border border-dark-outline-variant bg-dark-surface-container/60 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
              <button type="button" onClick={() => handleChangeLayer('temperature')} className="p-3.5 text-left hover:bg-dark-surface-container">
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Annual Mean</span>
                <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-dark-on-surface">
                  {climatology.annual.tempMeanC ?? '—'} <span className="text-[11px] text-amber-400">°C</span>
                </div>
              </button>
              <button type="button" onClick={() => handleChangeLayer('temperature')} className="p-3.5 text-left hover:bg-dark-surface-container">
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Seasonal Swing</span>
                <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-dark-on-surface">
                  {climatology.annual.seasonalAmplitudeC ?? '—'} <span className="text-[11px] text-dark-primary">°C</span>
                </div>
              </button>
              <button type="button" onClick={() => handleChangeLayer('precipitation')} className="p-3.5 text-left hover:bg-dark-surface-container">
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Annual Precip</span>
                <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-dark-on-surface">
                  {climatology.annual.annualPrecipMm != null ? Math.round(climatology.annual.annualPrecipMm) : '—'}{' '}
                  <span className="text-[11px] text-dark-secondary">mm/yr</span>
                </div>
              </button>
              <button type="button" onClick={() => handleChangeLayer('humidity')} className="p-3.5 text-left hover:bg-dark-surface-container">
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Mean Humidity</span>
                <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-dark-on-surface">
                  {climatology.annual.humidityPct ?? '—'} <span className="text-[11px] text-dark-tertiary">%</span>
                </div>
              </button>
              <button type="button" onClick={() => handleChangeLayer('wind')} className="p-3.5 text-left hover:bg-dark-surface-container">
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Solar / Wind</span>
                <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-dark-on-surface">
                  {climatology.annual.solarIrradianceKwhM2Day ?? '—'} <span className="text-[10px] text-amber-300">kWh/m²</span>
                </div>
                <span className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
                  Wind: {climatology.annual.windSpeedKmh ?? '—'} km/h
                </span>
              </button>
            </div>

            {/* Seasonal Matrix (DJF, MAM, JJA, SON) */}
            <div className="grid grid-cols-2 gap-px border border-dark-outline-variant bg-dark-outline-variant md:grid-cols-4">
              {climatology.seasonal.map((s) => (
                <div key={s.season} className="bg-dark-surface-container-low p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold text-dark-primary">{s.season}</span>
                    <span className="font-mono text-[10px] text-dark-on-surface-variant">{s.label}</span>
                  </div>
                  <div className="mt-1.5 font-mono text-[18px] font-semibold tabular-nums text-dark-on-surface">
                    {s.meanTempC ?? '—'} <span className="text-[11px] text-amber-400">°C</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
                    <span>{s.totalPrecipMm != null ? `${Math.round(s.totalPrecipMm)} mm` : '—'}</span>
                    <span>RH {s.meanHumidityPct ?? '—'}%</span>
                    <span>{s.meanSolarKwhM2Day ?? '—'} kWh/m²</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Climatology Graphs */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              <DynamicChartCard
                chart={climTempChart}
                height={260}
                onSave={(c) => onSaveChart(c, `${selectedLoc.name} Climatology`)}
                onInspectPoint={handleInspectPoint}
              />
              <DynamicChartCard
                chart={climPrecipChart}
                height={260}
                onSave={(c) => onSaveChart(c, `${selectedLoc.name} Climatology`)}
                onInspectPoint={handleInspectPoint}
              />
              <DynamicChartCard
                chart={climSolarChart}
                height={260}
                onSave={(c) => onSaveChart(c, `${selectedLoc.name} Climatology`)}
                onInspectPoint={handleInspectPoint}
              />
            </div>
          </>
        ) : null}
      </section>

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
              Multi-decade gridded ERA5 atmospheric reanalysis separated from live forecast and climatology normals. Drag the slider beneath charts to zoom/pan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { label: '10Y', val: 10 },
                { label: '20Y', val: 20 },
                { label: '30Y', val: 30 },
                { label: 'Full', val: 'full' as const },
              ] as const
            ).map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => handleQuickRange(btn.val)}
                className="rounded border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1 font-mono text-[11px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
              >
                {btn.label}
              </button>
            ))}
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

        {/* ERA5 Hairline KPI Ledger with Period Comparison */}
        <div className="grid grid-cols-2 divide-y divide-dark-outline-variant border border-dark-outline-variant bg-dark-surface-container/60 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Period Mean</span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {eraSummary.meanTempC ?? '—'} <span className="text-[12px] text-dark-primary">°C</span>
            </div>
          </div>
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">
              Early vs Recent Δ ({eraSummary.windowSize}{granularity === 'annual' ? 'y' : 'm'})
            </span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {eraSummary.tempDeltaC !== null
                ? `${eraSummary.tempDeltaC >= 0 ? '+' : ''}${eraSummary.tempDeltaC.toFixed(2)}`
                : '—'}{' '}
              <span className="text-[12px] text-amber-400">°C</span>
            </div>
            <div className="font-mono text-[9.5px] text-dark-on-surface-variant tabular-nums">
              {eraSummary.earlyLabel} ({eraSummary.firstPeriodMeanTempC ?? '—'}°) → {eraSummary.lateLabel} ({eraSummary.lastPeriodMeanTempC ?? '—'}°)
            </div>
          </div>
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Cumulative Precip</span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {eraSummary.totalPrecipMm ?? '—'} <span className="text-[12px] text-dark-secondary">mm</span>
            </div>
            {eraSummary.meanAnnualPrecipMm !== null && (
              <div className="font-mono text-[9.5px] text-dark-on-surface-variant tabular-nums">
                Mean: {eraSummary.meanAnnualPrecipMm} mm/yr
              </div>
            )}
          </div>
          <div className="p-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Grid Elevation</span>
            <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-dark-on-surface">
              {displayElev !== null ? Math.round(displayElev) : '—'}{' '}
              <span className="text-[12px] text-dark-on-surface-variant">m</span>
            </div>
            {eraSummary.warmestPeriod && (
              <div className="font-mono text-[9.5px] text-dark-on-surface-variant tabular-nums">
                Warmest: {eraSummary.warmestPeriod} ({eraSummary.warmestTempC}°)
              </div>
            )}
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
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <DynamicChartCard
              chart={tempChart}
              height={300}
              onSave={(c) => onSaveChart(c, selectedLoc.name)}
              onInspectPoint={handleInspectPoint}
            />
            <DynamicChartCard
              chart={precipChart}
              height={300}
              onSave={(c) => onSaveChart(c, selectedLoc.name)}
              onInspectPoint={handleInspectPoint}
            />
          </div>
        )}
      </section>

      {/* AI / Data-Grounded Scientific Explanations */}
      <section className="flex flex-col gap-4 border-t border-dark-outline-variant pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-dark-primary">
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {explanation
                  ? explanation.modelLabel
                  : 'Scientific Climate Explanation'}
              </span>
            </span>
            <h2 className="font-headline text-[24px] font-semibold text-dark-on-surface">
              How This Climate Works
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void loadExplanation()}
            disabled={explainLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 font-label text-[11px] text-dark-on-surface hover:border-dark-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${explainLoading ? 'animate-spin' : ''}`} />
            <span>Regenerate Explanation</span>
          </button>
        </div>

        {explainError && (
          <div className="border-l-2 border-amber-500 bg-amber-950/20 px-3 py-2 font-body text-[12px] text-amber-200">
            {explainError}
          </div>
        )}

        {explainLoading && !explanation ? (
          <div className="flex h-36 items-center justify-center gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low">
            <Loader2 className="h-5 w-5 animate-spin text-dark-primary" />
            <span className="font-body text-[13px] text-dark-on-surface-variant">
              Synthesizing scientific explanation from retrieved climate data…
            </span>
          </div>
        ) : explanation ? (
          <div className="flex flex-col gap-4">
            {/* Provenance notice */}
            <div className="flex items-start gap-2.5 border border-dark-outline-variant bg-dark-surface-container/60 px-4 py-2.5 font-mono text-[10.5px] text-dark-on-surface-variant">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dark-primary" />
              <span>
                Mode:{' '}
                <strong className="text-dark-on-surface">
                  {explanation.mode === 'ai_gemini' ? 'Gemini AI Synthesis' : 'Data-Grounded Deterministic Summary'}
                </strong>{' '}
                · {explanation.status.message}
              </span>
            </div>

            {/* Location & Climate Overviews */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="border border-dark-outline-variant bg-dark-surface-container-low p-5">
                <h3 className="font-mono text-[10.5px] uppercase tracking-wider text-dark-primary">
                  Location Overview
                </h3>
                <p className="mt-2 font-body text-[13px] leading-relaxed text-dark-on-surface">
                  {explanation.locationOverview}
                </p>
              </div>
              <div className="border border-dark-outline-variant bg-dark-surface-container-low p-5">
                <h3 className="font-mono text-[10.5px] uppercase tracking-wider text-dark-primary">
                  Climate Overview
                </h3>
                <p className="mt-2 font-body text-[13px] leading-relaxed text-dark-on-surface">
                  {explanation.climateOverview}
                </p>
              </div>
            </div>

            {/* How It Works */}
            {explanation.howItWorks.length > 0 && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {explanation.howItWorks.map((item) => (
                  <div key={item.heading} className="border border-dark-outline-variant bg-dark-surface-container/50 p-4">
                    <h4 className="font-title text-[14px] font-semibold text-dark-on-surface">
                      {item.heading}
                    </h4>
                    <p className="mt-1.5 font-body text-[12px] leading-relaxed text-dark-on-surface-variant">
                      {item.content}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Interesting Scientific Facts */}
            {explanation.interestingFacts.length > 0 && (
              <div className="border border-dark-outline-variant bg-dark-surface-container-low p-5">
                <h3 className="font-mono text-[10.5px] uppercase tracking-wider text-amber-400">
                  Key Data-Backed Scientific Insights
                </h3>
                <ul className="mt-2.5 flex flex-col gap-2">
                  {explanation.interestingFacts.map((fact, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 font-body text-[12.5px] leading-relaxed text-dark-on-surface">
                      <span className="mt-1 font-mono text-[10px] text-dark-primary">0{idx + 1}</span>
                      <span>{fact}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Graph Explanations */}
            {explanation.graphExplanations.length > 0 && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {explanation.graphExplanations.map((g) => (
                  <div key={g.graphId} className="flex flex-col gap-2 border border-dark-outline-variant bg-dark-surface-container-low p-4">
                    <h4 className="font-title text-[14px] font-semibold text-dark-on-surface">
                      {g.title}
                    </h4>
                    <p className="font-body text-[11.5px] text-dark-on-surface-variant">
                      <strong className="text-dark-on-surface">Measured:</strong> {g.whatIsMeasured}
                    </p>
                    <p className="font-body text-[11.5px] text-dark-on-surface-variant">
                      <strong className="text-dark-on-surface">Pattern:</strong> {g.pattern}
                    </p>
                    <p className="font-body text-[11.5px] text-dark-on-surface-variant">
                      <strong className="text-dark-on-surface">Why it matters:</strong> {g.whyItMatters}
                    </p>
                    <p className="mt-auto border-t border-dark-outline-variant/60 pt-2 font-mono text-[10px] text-amber-200/80">
                      Limit: {g.limitation}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Scientific Limitations */}
            <div className="border-l-2 border-dark-outline-variant bg-dark-surface-container/40 px-4 py-3">
              <h4 className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">
                Data Provenance & Limitations
              </h4>
              <ul className="mt-1.5 flex flex-col gap-1 font-body text-[11.5px] text-dark-on-surface-variant">
                {explanation.limitations.map((lim, i) => (
                  <li key={i}>• {lim}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
      </section>

      {/* Dedicated Geostationary Satellite Panel (IMD INSAT-3D / 3DR) */}
      <SatellitePanel
        feed={satFeed}
        loading={satLoading}
        error={satError}
        onRefresh={() => void loadSatellite()}
      />

      {/* Tabbed Dataset & Evidence Table */}
      <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-title text-[16px] font-semibold text-dark-on-surface">
              Dataset & Evidence Tables
            </h3>
            <span className="font-mono text-[11px] text-dark-on-surface-variant">
              {activeDataset.source} · {activeDataset.rows.length} rows
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-dark-surface-container p-1">
              {(
                [
                  { id: 'climatology', label: 'NASA POWER' },
                  { id: 'era5', label: 'ERA5 Historical' },
                  { id: 'hourly', label: '48h Forecast' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDatasetTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 font-label text-[11px] transition-colors ${
                    datasetTab === tab.id
                      ? 'bg-dark-surface-container-highest text-dark-primary'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => exportRowsToCsv(activeDataset.id, activeDataset.columns, activeDataset.rows)}
              disabled={activeDataset.rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 font-label text-[11px] text-dark-on-surface hover:border-dark-primary disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => onSaveDataset(activeDataset)}
              disabled={activeDataset.rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dark-primary/40 bg-dark-primary-container/20 px-3 py-1.5 font-label text-[11px] text-dark-primary hover:bg-dark-primary-container/35 disabled:opacity-40"
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>Save Dataset</span>
            </button>
          </div>
        </div>

        {activeDataset.rows.length > 0 ? (
          <div className="max-h-80 overflow-auto border border-dark-outline-variant bg-dark-surface-container-lowest">
            <table className="w-full text-left font-mono text-[11.5px] tabular-nums">
              <thead className="sticky top-0 border-b border-dark-outline-variant bg-dark-surface-container text-[10.5px] uppercase tracking-wider text-dark-on-surface-variant">
                <tr>
                  {activeDataset.columns.map((c) => (
                    <th key={c.key} className="whitespace-nowrap px-3 py-2 font-medium">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-outline-variant/50">
                {activeDataset.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-dark-surface-container/40">
                    {activeDataset.columns.map((c) => {
                      const val = (row as Record<string, string | number | null>)[c.key];
                      return (
                        <td key={c.key} className="whitespace-nowrap px-3 py-1.5 text-dark-on-surface">
                          {val === null || val === undefined ? '—' : String(val)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex h-28 items-center justify-center gap-2 border border-dark-outline-variant bg-dark-surface-container-lowest/50 font-mono text-[11px] text-dark-on-surface-variant">
            <Database className="h-4 w-4" />
            <span>No rows available for this dataset tab yet.</span>
          </div>
        )}
      </section>
    </div>
  );
}

export type WorkspaceId =
  | 'home'
  | 'research'
  | 'climate'
  | 'space'
  | 'reference'
  | 'history'
  | 'saved'
  | 'settings';

export type ProviderName =
  | 'openalex'
  | 'pubmed'
  | 'europe_pmc'
  | 'crossref'
  | 'arxiv'
  | 'nasa_exoplanets'
  | 'open_meteo'
  | 'pubchem'
  | 'uniprot'
  | 'rainviewer'
  | 'imd_insat'
  | 'mosdac'
  | 'gemini_synthesis';

export type ProviderStatusState =
  | 'complete'
  | 'partial'
  | 'unavailable'
  | 'failed';

export type ResearchStatus =
  | 'SUCCESS'
  | 'PARTIAL'
  | 'NEEDS_INPUT'
  | 'NO_RELEVANT_DATA'
  | 'UNSUPPORTED'
  | 'PROVIDER_FAILURE'
  | 'VALIDATION_FAILURE';

export type QueryIntent =
  | 'current_weather'
  | 'weather_forecast'
  | 'historical_climate'
  | 'climate_comparison'
  | 'scholarly_research'
  | 'numerical_dataset';

export type ResponseKind =
  | 'weather'
  | 'climate_dataset'
  | 'scholarly'
  | 'numerical_dataset'
  | 'clarification';

export interface ExecutionPlan {
  intent: QueryIntent;
  responseKind: ResponseKind;
  domain: string;
  requestedInfo: string[];
  locations: string[];
  timeScope: 'current' | 'forecast' | 'historical' | 'unspecified';
  evidenceType:
    | 'live_model_weather'
    | 'reanalysis_timeseries'
    | 'scholarly_literature'
    | 'catalog_dataset';
  selectedProviders: ProviderName[];
  excludedProviders: ProviderName[];
}

export interface WeatherResultLocation {
  name: string;
  region?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  elevation: number | null;
  matchedFrom?: string;
}

export interface WeatherResultEntry {
  location: WeatherResultLocation;
  current: LiveWeatherSnapshot | null;
  hourly: HourlyWeatherPoint[];
  requestedFocus: string[];
  forecastSummary?: {
    minTempC: number | null;
    maxTempC: number | null;
    totalPrecipMm: number | null;
    maxWindKmh: number | null;
    horizonHours: number;
  };
  historicalSummary?: {
    startYear: number;
    endYear: number;
    meanTempC: number | null;
    meanAnnualPrecipMm: number | null;
    latestYear: string;
    latestMeanTempC: number | null;
  };
}

export type EvidenceKind =
  | 'original_observation'
  | 'retrieved_dataset'
  | 'cleaned_data'
  | 'calculated_result'
  | 'estimated_value'
  | 'model_interpretation'
  | 'scholarly_finding';

export interface ProviderStatus {
  provider: ProviderName;
  label: string;
  status: ProviderStatusState;
  recordCount: number;
  latencyMs?: number;
  cached?: boolean;
  message?: string;
}

export interface ScientificPaper {
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  journal: string;
  doi?: string;
  url: string;
  abstract: string;
  source: 'OpenAlex' | 'PubMed' | 'Europe PMC' | 'Crossref' | 'arXiv';
  citationCount?: number;
  discipline?: string;
}

export interface ExoplanetRecord {
  name: string;
  radiusEarth: number | null;
  massEarth: number | null;
  orbitalPeriodDays: number | null;
  equilibriumTempK: number | null;
  discoveryYear: number | null;
  discoveryMethod: string;
  distanceParsec: number | null;
  stellarTempK: number | null;
}

export interface ClimatePoint {
  period: string;
  tempMeanC: number | null;
  tempMaxC: number | null;
  tempMinC: number | null;
  precipitationMm: number | null;
}

export interface CompoundRecord {
  cid: number;
  name: string;
  molecularFormula: string;
  molecularWeight: string;
  iupacName: string;
  xlogp?: number | null;
  hBondDonor?: number | null;
  hBondAcceptor?: number | null;
  url: string;
}

export interface ProteinRecord {
  accession: string;
  entryName: string;
  proteinName: string;
  organism: string;
  geneNames: string[];
  lengthAa: number | null;
  reviewed: boolean;
  url: string;
}

export type ChartKind = 'line' | 'bar' | 'scatter' | 'area';

export interface ChartSeriesSpec {
  key: string;
  label: string;
  color: string;
  unit?: string;
}

export interface DynamicChartSpec {
  id: string;
  title: string;
  description: string;
  kind: ChartKind;
  xKey: string;
  xLabel: string;
  xUnit?: string;
  yKey?: string;
  yLabel: string;
  yUnit?: string;
  series: ChartSeriesSpec[];
  source: string;
  provenance?: string;
  dateRange?: string;
  data: Record<string, string | number | null>[];
}

export interface NumericEvidence {
  label: string;
  value: string;
  unit?: string;
  source: string;
  kind?: EvidenceKind;
  context?: string;
}

export interface EvidenceItem {
  id: string;
  kind: EvidenceKind;
  label: string;
  detail: string;
  source: string;
}

export interface MismatchCorrection {
  id: string;
  category: 'routing' | 'schema' | 'unit' | 'visualisation' | 'data_quality' | 'provider';
  severity: 'info' | 'corrected' | 'warning';
  detected: string;
  actionTaken: string;
  originalValue?: string;
  correctedValue?: string;
}

export interface ValidationReport {
  passed: boolean;
  duplicatesRemoved: number;
  missingValuesDetected: number;
  invalidChartsRejected: number;
  unitConversionsApplied: number;
  temporalCoverage?: string;
  corrections: MismatchCorrection[];
}

export interface ClarificationPrompt {
  reason: string;
  question: string;
  missingField: 'location' | 'compound' | 'time_range' | 'topic';
  options: { label: string; value: string; refinedQuery: string }[];
}

export interface ResearchTableSpec {
  id: string;
  title: string;
  source: string;
  columns: { key: string; label: string }[];
  rows: Record<string, string | number | null>[];
}

export interface ResearchResponse {
  id: string;
  query: string;
  createdAt: string;
  status?: ResearchStatus;
  overallStatus: ProviderStatusState;
  intent?: QueryIntent;
  responseKind?: ResponseKind;
  executionPlan?: ExecutionPlan;
  weatherResults?: WeatherResultEntry[];
  filteredOutCount?: number;
  primaryDiscipline: string;
  secondaryDisciplines: string[];
  routingRationale: string;
  searchTermsUsed: string[];
  overview: string;
  mainFindings: string[];
  scientificExplanations: { heading: string; content: string }[];
  numericalEvidence: NumericEvidence[];
  evidenceItems?: EvidenceItem[];
  validationReport?: ValidationReport;
  clarification?: ClarificationPrompt;
  charts: DynamicChartSpec[];
  tables: ResearchTableSpec[];
  papers: ScientificPaper[];
  methodology: string;
  limitations: string[];
  relatedQuestions: string[];
  providerStatuses: ProviderStatus[];
  imageKey?:
    | 'nexus'
    | 'quantumOptics'
    | 'jwstNebula'
    | 'oceanCurrents'
    | 'crisprHelix'
    | 'earthRadiation';
}

export interface SavedDatasetRecord {
  id: string;
  title: string;
  source: string;
  savedAt: string;
  columns: { key: string; label: string }[];
  rows: Record<string, string | number | null>[];
}

export interface SavedVisualisationRecord {
  id: string;
  savedAt: string;
  chart: DynamicChartSpec;
  contextQuery?: string;
}

export interface AppSettings {
  showOpeningAnimation: boolean;
  defaultCitationFormat: 'APA' | 'BibTeX';
  externalFastApiUrl: string;
  providers: {
    openalex: boolean;
    pubmed: boolean;
    europe_pmc: boolean;
    crossref: boolean;
    arxiv: boolean;
    nasa_exoplanets: boolean;
    open_meteo: boolean;
    pubchem: boolean;
    uniprot: boolean;
  };
}

export interface HealthResponse {
  status: string;
  service: string;
  runtime: string;
  geminiConfigured: boolean;
  cache?: {
    entries: number;
    hits: number;
    misses: number;
    inFlight: number;
  };
  providers: { id: string; name: string; live: boolean }[];
}

export interface GeoLocationResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country: string;
  countryCode: string;
  admin1?: string;
  elevation: number | null;
  timezone: string;
  population: number | null;
  kind?: 'city' | 'region' | 'landmark' | 'coordinates';
  source?: 'open_meteo' | 'nominatim' | 'coordinates' | 'reference_region';
}

export interface MonthlyClimatologyPoint {
  month: string;
  monthIndex: number;
  tempMeanC: number | null;
  tempMaxC: number | null;
  tempMinC: number | null;
  precipMmDay: number | null;
  precipMmMonth: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  solarIrradianceKwhM2Day: number | null;
}

export interface SeasonalClimatologySummary {
  season: 'DJF' | 'MAM' | 'JJA' | 'SON';
  label: string;
  meanTempC: number | null;
  totalPrecipMm: number | null;
  meanHumidityPct: number | null;
  meanWindKmh: number | null;
  meanSolarKwhM2Day: number | null;
}

export interface ClimateClimatologyResponse {
  latitude: number;
  longitude: number;
  elevation: number | null;
  periodRange: string;
  sources: string[];
  annual: {
    tempMeanC: number | null;
    tempMaxC: number | null;
    tempMinC: number | null;
    annualPrecipMm: number | null;
    humidityPct: number | null;
    windSpeedKmh: number | null;
    solarIrradianceKwhM2Day: number | null;
    seasonalAmplitudeC: number | null;
  };
  monthly: MonthlyClimatologyPoint[];
  seasonal: SeasonalClimatologySummary[];
  status: ProviderStatus;
}

export interface TerrainSample {
  lat: number;
  lon: number;
  elevationM: number | null;
}

export interface TerrainProfileResponse {
  centerElevationM: number | null;
  minElevationM: number | null;
  maxElevationM: number | null;
  reliefM: number | null;
  radiusDeg: number;
  samples: TerrainSample[];
  status: ProviderStatus;
}

export interface ClimateGraphExplanation {
  graphId: string;
  title: string;
  whatIsMeasured: string;
  pattern: string;
  whyItMatters: string;
  limitation: string;
}

export interface ClimateExplanationResponse {
  mode: 'ai_gemini' | 'data_grounded_scientific';
  modelLabel: string;
  locationOverview: string;
  climateOverview: string;
  howItWorks: Array<{ heading: string; content: string }>;
  interestingFacts: string[];
  graphExplanations: ClimateGraphExplanation[];
  limitations: string[];
  generatedAt: string;
  status: ProviderStatus;
}

export interface LiveWeatherSnapshot {
  latitude: number;
  longitude: number;
  elevation: number | null;
  validTime: string;
  retrievedAt: string;
  updateIntervalSeconds: number;
  classification: 'model_estimate';
  provider: string;
  dataNote: string;
  temperature2mC: number | null;
  apparentTemperatureC: number | null;
  dewPoint2mC: number | null;
  relativeHumidityPct: number | null;
  surfacePressureHpa: number | null;
  pressureMslHpa: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  windGustsKmh: number | null;
  cloudCoverPct: number | null;
  precipitationMm: number | null;
  rainMm: number | null;
  showersMm: number | null;
  snowfallCm: number | null;
  missingFields: string[];
}

export interface HourlyWeatherPoint {
  time: string;
  temperature2mC: number | null;
  relativeHumidityPct: number | null;
  cloudCoverPct: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
}

export interface LiveWeatherResponse {
  current: LiveWeatherSnapshot | null;
  hourly: HourlyWeatherPoint[];
  status: ProviderStatus;
}

export interface GlobalGridSample {
  lat: number;
  lon: number;
  temperature2mC: number | null;
  relativeHumidityPct: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  cloudCoverPct: number | null;
  precipitationMm: number | null;
}

export interface GlobalGridResponse {
  samples: GlobalGridSample[];
  retrievedAt: string;
  validTime: string | null;
  classification: 'model_estimate';
  note: string;
  status: ProviderStatus;
}

export interface RadarFrame {
  time: number;
  isoTime: string;
  path: string;
  kind: 'past' | 'nowcast' | 'satellite_ir';
}

export interface RadarMetadata {
  host: string;
  version: string;
  generatedAt: string;
  retrievedAt: string;
  past: RadarFrame[];
  nowcast: RadarFrame[];
  tileSize: number;
  colorScheme: number;
  attribution: string;
  limitations: string[];
}

export interface RadarResponse {
  radar: RadarMetadata | null;
  satelliteIrFrames: RadarFrame[];
  status: ProviderStatus;
}

export interface SatelliteProductRecord {
  id: string;
  satellite: 'INSAT-3D' | 'INSAT-3DR';
  channel: 'TIR-1' | 'WV' | 'VIS';
  wavelength: string;
  title: string;
  coverage: 'Asia Sector' | 'Full Disk';
  spatialResolution: string;
  processingLevel: string;
  available: boolean;
  lastModified: string | null;
  sizeBytes: number | null;
  imageUrl: string;
  sourceUrl: string;
  boundsNote: string;
  attribution: string;
  classification: 'original_observation';
  caveat: string;
}

export interface SatelliteFeedResponse {
  retrievedAt: string;
  products: SatelliteProductRecord[];
  rainViewerIrFrames: RadarFrame[];
  rainViewerHost: string | null;
  statuses: ProviderStatus[];
  notes: string[];
}

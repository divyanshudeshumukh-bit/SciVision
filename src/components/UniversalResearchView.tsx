import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudRain,
  Copy,
  Database,
  Download,
  Droplets,
  ExternalLink,
  FlaskConical,
  Gauge,
  HelpCircle,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Thermometer,
  Wind,
  XCircle,
} from 'lucide-react';
import { ASSETS } from '../data/scienceData';
import { buildSavedChartId } from '../hooks/useSciVisionStore';
import {
  exportRowsToCsv,
  formatPaperApa,
  formatPaperBibtex,
} from '../services/api';
import type {
  DynamicChartSpec,
  EvidenceKind,
  ProviderStatusState,
  ResearchResponse,
  ResearchStatus,
  SavedDatasetRecord,
  ScientificPaper,
  WeatherResultEntry,
} from '../types/scivision';
import { DynamicChartCard } from './DynamicChartCard';
import { ImageWithFallback } from './ImageWithFallback';

interface UniversalResearchViewProps {
  result: ResearchResponse | null;
  loading: boolean;
  error: string | null;
  isResultSaved: boolean;
  savedPaperIds: Set<string>;
  savedChartIds: Set<string>;
  defaultCitationFormat: 'APA' | 'BibTeX';
  onRunQuery: (query: string) => void;
  onToggleSaveResult: (id: string) => void;
  onToggleSavePaper: (paper: ScientificPaper) => void;
  onSaveDataset: (dataset: Omit<SavedDatasetRecord, 'savedAt'>) => void;
  onSaveChart: (chart: DynamicChartSpec, contextQuery?: string) => void;
}

const STATUS_META: Record<
  ProviderStatusState,
  { label: string; colorClass: string; Icon: typeof CheckCircle2 }
> = {
  complete: { label: 'Complete', colorClass: 'text-success', Icon: CheckCircle2 },
  partial: { label: 'Partial', colorClass: 'text-warning', Icon: AlertTriangle },
  unavailable: { label: 'Unavailable', colorClass: 'text-dark-on-surface-variant', Icon: AlertTriangle },
  failed: { label: 'Failed', colorClass: 'text-rose-400', Icon: XCircle },
};

const UNIFIED_STATUS_META: Record<
  ResearchStatus,
  {
    label: string;
    description: string;
    colorClass: string;
    borderClass: string;
    bgClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  SUCCESS: {
    label: 'SUCCESS',
    description: 'Verified evidence retrieved across active scientific providers and validated.',
    colorClass: 'text-success',
    borderClass: 'border-success/35',
    bgClass: 'bg-success/5',
    Icon: CheckCircle2,
  },
  PARTIAL: {
    label: 'PARTIAL',
    description: 'Evidence retrieved with partial provider coverage or non-fatal degradation.',
    colorClass: 'text-warning',
    borderClass: 'border-warning/35',
    bgClass: 'bg-warning/5',
    Icon: AlertTriangle,
  },
  NEEDS_INPUT: {
    label: 'NEEDS_INPUT',
    description: 'Additional specification is required before querying location-sensitive datasets.',
    colorClass: 'text-dark-primary',
    borderClass: 'border-dark-primary/45',
    bgClass: 'bg-dark-primary-container/15',
    Icon: HelpCircle,
  },
  NO_RELEVANT_DATA: {
    label: 'NO_RELEVANT_DATA',
    description: 'Live providers responded without matching records for this inquiry.',
    colorClass: 'text-dark-on-surface-variant',
    borderClass: 'border-dark-outline-variant',
    bgClass: 'bg-dark-surface-container',
    Icon: AlertTriangle,
  },
  UNSUPPORTED: {
    label: 'UNSUPPORTED',
    description: 'This request falls outside the supported scientific data capabilities.',
    colorClass: 'text-dark-on-surface-variant',
    borderClass: 'border-dark-outline-variant',
    bgClass: 'bg-dark-surface-container',
    Icon: AlertTriangle,
  },
  PROVIDER_FAILURE: {
    label: 'PROVIDER_FAILURE',
    description: 'Enabled upstream scientific providers failed to respond. No mock data was substituted.',
    colorClass: 'text-rose-400',
    borderClass: 'border-rose-500/40',
    bgClass: 'bg-rose-950/20',
    Icon: XCircle,
  },
  VALIDATION_FAILURE: {
    label: 'VALIDATION_FAILURE',
    description: 'Retrieved records failed strict integrity or unit validation checks.',
    colorClass: 'text-rose-400',
    borderClass: 'border-rose-500/40',
    bgClass: 'bg-rose-950/20',
    Icon: XCircle,
  },
};

const EVIDENCE_KIND_META: Record<
  EvidenceKind,
  { label: string; colorClass: string }
> = {
  original_observation: { label: 'Original Observation', colorClass: 'text-success' },
  retrieved_dataset: { label: 'Retrieved Dataset', colorClass: 'text-dark-primary' },
  cleaned_data: { label: 'Cleaned / Normalized', colorClass: 'text-dark-secondary' },
  calculated_result: { label: 'Calculated Result', colorClass: 'text-dark-tertiary' },
  estimated_value: { label: 'Estimated Value', colorClass: 'text-warning' },
  model_interpretation: { label: 'Model Interpretation', colorClass: 'text-warning' },
  scholarly_finding: { label: 'Scholarly Finding', colorClass: 'text-dark-primary' },
};

function deriveStatus(res: ResearchResponse): ResearchStatus {
  if (res.status) return res.status;
  if (res.overallStatus === 'complete') return 'SUCCESS';
  if (res.overallStatus === 'partial') return 'PARTIAL';
  if (res.overallStatus === 'failed') return 'PROVIDER_FAILURE';
  return 'NO_RELEVANT_DATA';
}

function formatBearing(deg: number | null | undefined): string {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${Math.round(deg)}° ${dirs[idx]}`;
}

function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Unavailable';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function fmtNum(val: number | null | undefined, unit: string, digits = 1): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return `${val.toFixed(digits)}${unit}`;
}

function WeatherConditionsCard({ entry }: { entry: WeatherResultEntry }) {
  const { location, current, forecastSummary, requestedFocus } = entry;
  const focusSet = new Set(requestedFocus.map((f) => f.toLowerCase()));
  const highlight = (key: string) =>
    focusSet.has(key) ? 'border-dark-primary/50 bg-dark-primary-container/10' : 'border-dark-outline-variant/70 bg-dark-surface-container-low/60';

  return (
    <article className="flex flex-col gap-5 border border-dark-outline-variant bg-dark-surface-container-low/70 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-dark-outline-variant pb-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-dark-primary">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {location.name}
              {location.region && location.region !== location.name ? `, ${location.region}` : ''} · {location.country}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-dark-on-surface-variant tabular-nums">
            <span>
              {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}°
            </span>
            <span className="text-dark-outline">·</span>
            <span>{location.timezone}</span>
            {location.elevation !== null && (
              <>
                <span className="text-dark-outline">·</span>
                <span>{Math.round(location.elevation)} m elev.</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-0.5 text-right">
          <div className="flex items-baseline gap-1">
            <Thermometer className="mr-1 h-5 w-5 self-center text-dark-primary" aria-hidden="true" />
            <span className="font-mono text-[38px] font-semibold leading-none tabular-nums text-dark-on-surface">
              {current?.temperature2mC !== null && current?.temperature2mC !== undefined
                ? current.temperature2mC.toFixed(1)
                : '—'}
            </span>
            <span className="font-mono text-[16px] text-dark-primary">°C</span>
          </div>
          {current?.apparentTemperatureC !== null && current?.apparentTemperatureC !== undefined && (
            <span className="font-mono text-[11px] text-dark-on-surface-variant tabular-nums">
              Feels like {current.apparentTemperatureC.toFixed(1)} °C
            </span>
          )}
        </div>
      </div>

      {/* Explicit Model Estimate Badge / Disclaimer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-warning/70 bg-warning/5 px-3 py-2 font-mono text-[10px] tracking-wide text-warning">
        <span>
          MODEL ESTIMATE · Valid {formatUtcTimestamp(current?.validTime)} · Open-Meteo NWP
        </span>
        <span className="text-dark-on-surface-variant">
          Not a ground-station gauge reading
        </span>
      </div>

      {/* Primary Weather Metrics Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className={`flex flex-col gap-1 border p-3 ${highlight('humidity')}`}>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-dark-on-surface-variant">
            <Droplets className="h-3 w-3 text-dark-primary" aria-hidden="true" />
            Humidity
          </span>
          <span className="font-mono text-[18px] font-semibold tabular-nums text-dark-on-surface">
            {fmtNum(current?.relativeHumidityPct, '%', 0)}
          </span>
          <span className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            Dew pt {fmtNum(current?.dewPoint2mC, '°C', 1)}
          </span>
        </div>

        <div className={`flex flex-col gap-1 border p-3 ${highlight('precipitation')}`}>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-dark-on-surface-variant">
            <CloudRain className="h-3 w-3 text-dark-primary" aria-hidden="true" />
            Precipitation
          </span>
          <span className="font-mono text-[18px] font-semibold tabular-nums text-dark-on-surface">
            {fmtNum(current?.precipitationMm, ' mm', 2)}
          </span>
          <span className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            Rain {fmtNum(current?.rainMm, ' mm', 2)}
          </span>
        </div>

        <div className={`flex flex-col gap-1 border p-3 ${highlight('wind')}`}>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-dark-on-surface-variant">
            <Wind className="h-3 w-3 text-dark-primary" aria-hidden="true" />
            Wind
          </span>
          <span className="font-mono text-[18px] font-semibold tabular-nums text-dark-on-surface">
            {fmtNum(current?.windSpeedKmh, ' km/h', 1)}
          </span>
          <span className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            {formatBearing(current?.windDirectionDeg)}
          </span>
        </div>

        <div className={`flex flex-col gap-1 border p-3 ${highlight('cloud_cover')}`}>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-dark-on-surface-variant">
            <Cloud className="h-3 w-3 text-dark-primary" aria-hidden="true" />
            Cloud Cover
          </span>
          <span className="font-mono text-[18px] font-semibold tabular-nums text-dark-on-surface">
            {fmtNum(current?.cloudCoverPct, '%', 0)}
          </span>
          <span className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            Gusts {fmtNum(current?.windGustsKmh, ' km/h', 1)}
          </span>
        </div>

        <div className={`flex flex-col gap-1 border p-3 ${highlight('pressure')}`}>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-dark-on-surface-variant">
            <Gauge className="h-3 w-3 text-dark-primary" aria-hidden="true" />
            Pressure (MSL)
          </span>
          <span className="font-mono text-[18px] font-semibold tabular-nums text-dark-on-surface">
            {fmtNum(current?.pressureMslHpa, ' hPa', 0)}
          </span>
          <span className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            Surface {fmtNum(current?.surfacePressureHpa, ' hPa', 0)}
          </span>
        </div>

        <div className={`flex flex-col gap-1 border p-3 ${highlight('forecast')}`}>
          <span className="font-mono text-[10px] uppercase text-dark-on-surface-variant">
            {forecastSummary ? `${forecastSummary.horizonHours}h Range` : 'Forecast'}
          </span>
          <span className="font-mono text-[15px] font-semibold tabular-nums text-dark-on-surface">
            {forecastSummary &&
            forecastSummary.minTempC !== null &&
            forecastSummary.maxTempC !== null
              ? `${forecastSummary.minTempC.toFixed(1)}–${forecastSummary.maxTempC.toFixed(1)}°C`
              : '—'}
          </span>
          <span className="font-mono text-[10px] text-dark-on-surface-variant tabular-nums">
            {forecastSummary?.totalPrecipMm !== null && forecastSummary?.totalPrecipMm !== undefined
              ? `Σ ${forecastSummary.totalPrecipMm.toFixed(1)} mm`
              : 'No precip summary'}
          </span>
        </div>
      </div>

      {requestedFocus.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-dark-on-surface-variant">
          <span className="uppercase tracking-wider">Requested focus:</span>
          {requestedFocus.map((f) => (
            <span key={f} className="border border-dark-outline-variant px-2 py-0.5 text-dark-primary">
              {f.replace(/_/g, ' ')}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}

export function UniversalResearchView({
  result,
  loading,
  error,
  isResultSaved,
  savedPaperIds,
  savedChartIds,
  defaultCitationFormat,
  onRunQuery,
  onToggleSaveResult,
  onToggleSavePaper,
  onSaveDataset,
  onSaveChart,
}: UniversalResearchViewProps) {
  const [draftQuery, setDraftQuery] = useState(result?.query ?? '');
  const [customLocation, setCustomLocation] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (result?.query) {
      setDraftQuery(result.query);
    }
  }, [result?.query]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draftQuery.trim()) return;
    onRunQuery(draftQuery.trim());
  };

  const handleClarificationSubmit = (e: FormEvent) => {
    e.preventDefault();
    const loc = customLocation.trim();
    if (!loc || !result) return;
    const baseQuery = result.query.trim().replace(/[?.!]+$/, '');
    const refined = `${baseQuery} in ${loc}`;
    setCustomLocation('');
    setDraftQuery(refined);
    onRunQuery(refined);
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const imageSrc =
    result?.imageKey && ASSETS[result.imageKey] ? ASSETS[result.imageKey] : undefined;

  return (
    <div className="flex flex-col gap-6 pb-12">
      {/* Persistent Research Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 border-b border-dark-outline-variant bg-dark-surface-container-low/70 px-1 py-3 focus-within:border-dark-primary sm:flex-row sm:items-center sm:px-4"
      >
        <div className="flex flex-1 items-center gap-3">
          <Search className="h-4.5 w-4.5 shrink-0 text-dark-primary" aria-hidden="true" />
          <input
            type="text"
            value={draftQuery}
            onChange={(e) => setDraftQuery(e.target.value)}
            placeholder="Ask any scientific question across biology, physics, chemistry, astronomy, climate, or math..."
            className="w-full border-0 bg-transparent p-0 font-body text-[14px] text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:outline-none focus:ring-0"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !draftQuery.trim()}
          className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap bg-dark-primary px-4 py-2 font-label text-[12px] font-semibold text-dark-on-primary transition-colors hover:bg-dark-secondary hover:text-dark-on-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Investigating…</span>
            </>
          ) : (
            <>
              <span>Investigate</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      {/* Loading State */}
      {loading && (
        <div className="flex flex-col items-center justify-center gap-4 border-y border-dark-outline-variant bg-dark-surface-container-low/40 px-6 py-16 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-dark-primary" />
          <div className="flex flex-col gap-1">
            <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
              Querying live scientific repositories
            </h2>
            <p className="max-w-md font-body text-[13px] text-dark-on-surface-variant">
              Classifying query intent, selecting only relevant live data
              providers, and validating returned scientific evidence.
            </p>
          </div>
        </div>
      )}

      {/* Explicit Error State */}
      {!loading && error && (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-4 border-l-2 border-rose-400 bg-rose-950/20 px-5 py-4"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-rose-300">
              <XCircle className="h-5 w-5 shrink-0" />
              <h2 className="font-title text-[15px] font-semibold">
                Research request failed
              </h2>
            </div>
            <p className="font-body text-[13px] text-dark-on-surface-variant">{error}</p>
          </div>
          {draftQuery.trim() && (
            <button
              type="button"
              onClick={() => onRunQuery(draftQuery.trim())}
              className="inline-flex shrink-0 items-center gap-1.5 border border-rose-400/50 bg-rose-950/40 px-3.5 py-2 font-label text-[12px] font-medium text-rose-200 hover:bg-rose-900/50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && !result && (
        <div className="flex flex-col items-start gap-6 border-y border-dark-outline-variant py-12">
          <div className="flex items-center gap-2.5 font-mono text-[11px] uppercase tracking-wider text-dark-primary">
            <FlaskConical className="h-4 w-4" />
            <span>Universal Evidence Dossier</span>
          </div>
          <div className="flex max-w-2xl flex-col gap-2">
            <h2 className="font-headline text-[28px] font-semibold leading-tight text-dark-on-surface">
              Ready for open-ended scientific research
            </h2>
            <p className="font-body text-[14px] leading-relaxed text-dark-on-surface-variant">
              Enter any question above—from extremophile survival mechanisms to
              superconductivity or exoplanet atmospheres. SciVision routes the
              question to matching live data providers and never fabricates mock results.
            </p>
          </div>
          <div className="grid w-full grid-cols-1 divide-y divide-dark-outline-variant border-y border-dark-outline-variant md:grid-cols-2 md:divide-x">
            {[
              'How do living organisms survive in extreme environments?',
              'Investigate the relationship between ocean temperatures and marine biodiversity.',
              'Explain the physics behind superconductivity.',
              'Research recent developments in gene editing.',
            ].map((example, idx) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setDraftQuery(example);
                  onRunQuery(example);
                }}
                className="group flex items-center justify-between gap-3 px-4 py-3 text-left font-body text-[13px] text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container-low hover:text-dark-on-surface"
              >
                <span className="flex items-baseline gap-2.5">
                  <span className="font-mono text-[10px] text-dark-primary">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span>{example}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-dark-outline transition-colors group-hover:text-dark-primary" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Full Evidence-Backed Results Interface */}
      {!loading &&
        result &&
        (() => {
          const unifiedStatus = deriveStatus(result);
          const unifiedMeta = UNIFIED_STATUS_META[unifiedStatus];
          const UnifiedIcon = unifiedMeta.Icon;
          const validation = result.validationReport;
          const evidenceItems = result.evidenceItems ?? [];
          const hasCorrections = (validation?.corrections?.length ?? 0) > 0;
          const responseKind = result.responseKind ?? 'scholarly';
          const isWeather = responseKind === 'weather' && (result.weatherResults?.length ?? 0) > 0;
          const isClimateDataset = responseKind === 'climate_dataset';
          const isNumericalDataset = responseKind === 'numerical_dataset';
          const isClarification = responseKind === 'clarification' || unifiedStatus === 'NEEDS_INPUT';
          const isScholarly = !isWeather && !isClimateDataset && !isNumericalDataset && !isClarification;
          const showMastheadImage = isScholarly && Boolean(imageSrc);
          const filteredOutCount = result.filteredOutCount ?? 0;

          return (
            <div className="flex flex-col gap-8">
              {/* Unified Research Status Rule */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 border-l-2 px-4 py-2.5 ${unifiedMeta.borderClass} ${unifiedMeta.bgClass}`}
              >
                <div className="flex items-start gap-2.5">
                  <UnifiedIcon className={`mt-0.5 h-4 w-4 shrink-0 ${unifiedMeta.colorClass}`} />
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className={`font-mono text-[11px] font-semibold tracking-wider ${unifiedMeta.colorClass}`}>
                      {unifiedMeta.label}
                    </span>
                    <span className="font-body text-[12px] text-dark-on-surface-variant">
                      {unifiedMeta.description}
                    </span>
                  </div>
                </div>
                {(unifiedStatus === 'PROVIDER_FAILURE' || unifiedStatus === 'VALIDATION_FAILURE') && (
                  <button
                    type="button"
                    onClick={() => onRunQuery(result.query)}
                    className="inline-flex shrink-0 items-center gap-1.5 border border-rose-400/50 bg-rose-950/40 px-3 py-1.5 font-label text-[12px] font-medium text-rose-200 hover:bg-rose-900/50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry Query</span>
                  </button>
                )}
              </div>

              {/* Interactive Clarification Panel for NEEDS_INPUT */}
              {unifiedStatus === 'NEEDS_INPUT' && result.clarification && (
                <section className="flex flex-col gap-4 border-y border-dark-primary/45 bg-dark-surface-container-low/70 py-5 px-4">
                  <div className="flex flex-col gap-1">
                    <span className="font-mono text-[11px] tracking-wider text-dark-primary">
                      CLARIFICATION REQUIRED · {result.clarification.missingField.toUpperCase()}
                    </span>
                    <h2 className="font-title text-[17px] font-semibold text-dark-on-surface">
                      {result.clarification.question}
                    </h2>
                    <p className="font-body text-[13px] text-dark-on-surface-variant">
                      {result.clarification.reason}
                    </p>
                  </div>

                  {result.clarification.options.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {result.clarification.options.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setDraftQuery(opt.refinedQuery);
                            onRunQuery(opt.refinedQuery);
                          }}
                          className="border border-dark-outline-variant bg-dark-surface-container-lowest px-3.5 py-2 font-label text-[12px] font-medium text-dark-on-surface transition-colors hover:border-dark-primary hover:text-dark-primary"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleClarificationSubmit}
                    className="flex flex-col gap-2 pt-1 sm:flex-row"
                  >
                    <input
                      type="text"
                      value={customLocation}
                      onChange={(e) => setCustomLocation(e.target.value)}
                      placeholder="Or enter a city name or coordinates (e.g., Tokyo, or 35.68, 139.65)"
                      className="flex-1 border border-dark-outline-variant bg-dark-surface-container-lowest px-3.5 py-2 font-mono text-[12px] text-dark-on-surface placeholder:text-dark-on-surface-variant/60 focus:border-dark-primary focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!customLocation.trim()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 bg-dark-primary px-4 py-2 font-label text-[12px] font-semibold text-dark-on-primary hover:bg-dark-secondary hover:text-dark-on-secondary disabled:opacity-50"
                    >
                      <span>Run With Location</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </section>
              )}

              {/* Header & Discipline Identification (Adaptive Masthead) */}
              <section className="grid grid-cols-1 gap-6 border-b border-dark-outline-variant pb-7 lg:grid-cols-12">
                <div className={`flex flex-col justify-between gap-5 ${showMastheadImage ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
                  <div className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wider">
                      <span className="text-dark-primary">
                        {isWeather
                          ? 'LIVE WEATHER MODEL'
                          : isClimateDataset
                          ? 'HISTORICAL CLIMATE DATASET'
                          : isNumericalDataset
                          ? 'NUMERICAL DATASET'
                          : result.primaryDiscipline}
                      </span>
                      {!isWeather && result.secondaryDisciplines.length > 0 && (
                        <>
                          <span className="text-dark-outline">/</span>
                          <span className="text-dark-on-surface-variant">
                            {result.secondaryDisciplines.join(', ')}
                          </span>
                        </>
                      )}
                      {result.executionPlan && (
                        <>
                          <span className="text-dark-outline">/</span>
                          <span className="text-dark-on-surface-variant">
                            {result.executionPlan.intent.replace(/_/g, ' ')}
                          </span>
                        </>
                      )}
                    </div>

                    <h1 className="font-headline text-[30px] font-semibold leading-[1.15] text-dark-on-surface text-balance sm:text-[36px]">
                      {result.query}
                    </h1>

                    <p className="max-w-3xl font-body text-[13px] leading-relaxed text-dark-on-surface-variant">
                      {result.routingRationale}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <button
                      type="button"
                      onClick={() => onToggleSaveResult(result.id)}
                      className={`inline-flex items-center gap-1.5 border px-3 py-1.5 font-label text-[12px] font-medium transition-colors ${
                        isResultSaved
                          ? 'border-dark-primary/60 bg-dark-primary-container/25 text-dark-primary'
                          : 'border-dark-outline-variant bg-transparent text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface'
                      }`}
                    >
                      {isResultSaved ? (
                        <BookmarkCheck className="h-4 w-4" />
                      ) : (
                        <Bookmark className="h-4 w-4" />
                      )}
                      <span>{isResultSaved ? 'Result Saved' : 'Save Dossier'}</span>
                    </button>
                    {result.searchTermsUsed.length > 0 && (
                      <span className="font-mono text-[11px] text-dark-on-surface-variant">
                        {isWeather || isClimateDataset ? 'Resolved: ' : 'Terms: '}
                        {result.searchTermsUsed.join(', ')}
                      </span>
                    )}
                  </div>
                </div>

                {showMastheadImage && imageSrc && (
                  <div className="overflow-hidden border border-dark-outline-variant bg-dark-surface-container-lowest lg:col-span-4">
                    <ImageWithFallback
                      src={imageSrc}
                      alt={`${result.primaryDiscipline} scientific visual`}
                      className="h-48 w-full object-cover lg:h-full"
                      fallbackIcon={FlaskConical}
                    />
                  </div>
                )}
              </section>

              {/* Dedicated Current Weather Conditions Panel */}
              {isWeather && result.weatherResults && (
                <section aria-label="Current weather conditions" className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-headline text-[22px] font-semibold text-dark-on-surface">
                      {result.weatherResults.length > 1
                        ? `Current Conditions Comparison (${result.weatherResults.length} locations)`
                        : 'Current Weather Conditions'}
                    </h2>
                    <span className="font-mono text-[11px] text-dark-on-surface-variant">
                      Source: Open-Meteo Forecast API · Model Estimate
                    </span>
                  </div>
                  <div className="flex flex-col gap-4">
                    {result.weatherResults.map((entry) => (
                      <WeatherConditionsCard
                        key={`${entry.location.name}-${entry.location.latitude}-${entry.location.longitude}`}
                        entry={entry}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Historical Climate Reanalysis Note */}
              {isClimateDataset && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-warning/70 bg-warning/5 px-4 py-2.5 font-mono text-[11px] text-warning">
                  <span>
                    REANALYSIS / MODELLED TIME SERIES · Open-Meteo ERA5 Historical Archive
                  </span>
                  <span className="text-dark-on-surface-variant">
                    Gridded reanalysis, not a single local rain/temperature gauge
                  </span>
                </div>
              )}

              {/* Numerical Evidence Ledger (strictly real retrieved counts/metrics) */}
              {result.numericalEvidence.length > 0 && (
                <section
                  aria-label="Numerical evidence summary"
                  className="grid grid-cols-2 gap-px border border-dark-outline-variant bg-dark-outline-variant lg:grid-cols-4"
                >
                  {result.numericalEvidence.map((item) => (
                    <div
                      key={item.label}
                      className="flex flex-col gap-1 bg-dark-surface-container-low px-4 py-3.5"
                    >
                      <span className="font-label text-[11px] uppercase tracking-wide text-dark-on-surface-variant">
                        {item.label}
                      </span>
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono text-[24px] font-semibold tabular-nums text-dark-on-surface">
                          {item.value}
                        </span>
                        {item.unit && (
                          <span className="font-mono text-[11px] text-dark-primary">
                            {item.unit}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-dark-on-surface-variant/80">
                        {item.source}
                        {item.kind ? ` · ${EVIDENCE_KIND_META[item.kind].label}` : ''}
                      </span>
                    </div>
                  ))}
                </section>
              )}

              {/* Research Overview & Main Findings (Hidden on single-location weather where dedicated conditions card leads) */}
              {!isWeather && (
                <div className="grid grid-cols-1 gap-8 border-b border-dark-outline-variant pb-8 lg:grid-cols-12">
                  <section className="flex flex-col gap-4 lg:col-span-7">
                    <div className="sci-dossier-rule pb-2">
                      <h2 className="font-headline text-[22px] font-semibold text-dark-on-surface">
                        {isClimateDataset
                          ? 'Climate Summary'
                          : isNumericalDataset
                          ? 'Dataset Overview'
                          : 'Research Overview'}
                      </h2>
                    </div>
                    <p className="font-body text-[14px] leading-[1.75] text-dark-on-surface-variant">
                      {result.overview}
                    </p>

                    {result.scientificExplanations.length > 0 && (
                      <div className="mt-2 flex flex-col divide-y divide-dark-outline-variant border-t border-dark-outline-variant">
                        {result.scientificExplanations.map((ex, i) => (
                          <div key={i} className="flex flex-col gap-1 py-3.5">
                            <h4 className="font-title text-[14px] font-medium text-dark-primary">
                              {ex.heading}
                            </h4>
                            <p className="font-body text-[13px] leading-relaxed text-dark-on-surface-variant">
                              {ex.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="flex flex-col gap-4 lg:col-span-5 lg:border-l lg:border-dark-outline-variant lg:pl-8">
                    <div className="sci-dossier-rule pb-2">
                      <h2 className="font-headline text-[22px] font-semibold text-dark-on-surface">
                        {isClimateDataset || isNumericalDataset ? 'Key Measurements' : 'Main Findings'}
                      </h2>
                    </div>
                    {result.mainFindings.length === 0 ? (
                      <p className="font-body text-[13px] text-dark-on-surface-variant">
                        {isScholarly
                          ? 'No synthesized findings were returned for this query. Inspect the retrieved references below.'
                          : 'No additional summary observations were returned for this dataset.'}
                      </p>
                    ) : (
                      <ul className="flex flex-col divide-y divide-dark-outline-variant/70">
                        {result.mainFindings.map((finding, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-3 py-3 font-body text-[13px] leading-relaxed text-dark-on-surface"
                          >
                            <span className="mt-0.5 font-mono text-[11px] tabular-nums text-dark-primary">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span>{finding}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              )}

              {/* Compact Summary Strip on Weather Queries */}
              {isWeather && result.mainFindings.length > 0 && (
                <section className="flex flex-col gap-2 border-b border-dark-outline-variant pb-6">
                  <h2 className="font-mono text-[11px] uppercase tracking-wider text-dark-on-surface-variant">
                    Condition Summary
                  </h2>
                  <ul className="flex flex-col divide-y divide-dark-outline-variant/70">
                    {result.mainFindings.map((finding, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-3 py-2 font-body text-[13px] text-dark-on-surface"
                      >
                        <span className="mt-0.5 font-mono text-[11px] tabular-nums text-dark-primary">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span>{finding}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

          {/* Interactive Recharts Visualisations */}
          {result.charts.length > 0 && (
            <section className="flex flex-col gap-4">
              <h2 className="font-headline text-[22px] font-semibold text-dark-on-surface">
                Evidence Visualisations
              </h2>
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                {result.charts.map((chart) => {
                  const chartKey = buildSavedChartId(chart.id, result.query);
                  return (
                    <DynamicChartCard
                      key={chart.id}
                      chart={chart}
                      isSaved={savedChartIds.has(chartKey)}
                      onSave={(c) => onSaveChart(c, result.query)}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {/* Structured Data Tables */}
          {result.tables.length > 0 &&
            result.tables.map((tbl) => (
              <section
                key={tbl.id}
                className="flex flex-col gap-3 border-t border-dark-outline-variant pt-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-title text-[16px] font-semibold text-dark-on-surface">
                      {tbl.title}
                    </h3>
                    <span className="font-mono text-[11px] text-dark-on-surface-variant">
                      Source: {tbl.source}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onSaveDataset({
                          id: `${tbl.id}-${result.id}`,
                          title: tbl.title,
                          source: tbl.source,
                          columns: tbl.columns,
                          rows: tbl.rows,
                        })
                      }
                      className="inline-flex items-center gap-1.5 border border-dark-outline-variant bg-dark-surface-container-low px-2.5 py-1.5 font-label text-[11px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
                    >
                      <Database className="h-3.5 w-3.5" />
                      <span>Save Dataset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportRowsToCsv(tbl.id, tbl.columns, tbl.rows)}
                      className="inline-flex items-center gap-1.5 border border-dark-outline-variant bg-dark-surface-container-low px-2.5 py-1.5 font-label text-[11px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>CSV</span>
                    </button>
                  </div>
                </div>
                <div className="max-h-[340px] overflow-auto border border-dark-outline-variant">
                  <table className="w-full border-collapse text-left font-mono text-[12px] tabular-nums">
                    <thead className="sticky top-0 bg-dark-surface-container text-dark-on-surface-variant">
                      <tr>
                        {tbl.columns.map((c) => (
                          <th
                            key={c.key}
                            className="whitespace-nowrap border-b border-dark-outline-variant px-3.5 py-2.5 font-medium"
                          >
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tbl.rows.map((r, ri) => (
                        <tr
                          key={ri}
                          className="border-b border-dark-outline-variant/60 hover:bg-dark-surface-container/60"
                        >
                          {tbl.columns.map((c) => (
                            <td
                              key={c.key}
                              className="whitespace-nowrap px-3.5 py-2 text-dark-on-surface"
                            >
                              {r[c.key] ?? '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}

          {/* Live Peer-Reviewed References — Shown for scholarly queries (or when papers exist) */}
          {(isScholarly || result.papers.length > 0) && (
            <section className="flex flex-col gap-4 border-t border-dark-outline-variant pt-7">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-headline text-[22px] font-semibold text-dark-on-surface">
                  References & Citations ({result.papers.length})
                </h2>
                <span className="font-mono text-[11px] text-dark-on-surface-variant">
                  Verified from live APIs · Default format: {defaultCitationFormat}
                </span>
              </div>

              {result.papers.length === 0 ? (
                <p className="font-body text-[13px] text-dark-on-surface-variant">
                  {filteredOutCount > 0
                    ? `No relevant papers matched this query (${filteredOutCount} off-topic upstream ${filteredOutCount === 1 ? 'record was' : 'records were'} filtered out by relevance validation).`
                    : 'No papers returned by the enabled scholarly providers for this search query.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                  {result.papers.map((paper, idx) => {
                    const isSaved = savedPaperIds.has(paper.id);
                    const copyText =
                      defaultCitationFormat === 'BibTeX'
                        ? formatPaperBibtex(paper)
                        : formatPaperApa(paper);
                    const ck = `${paper.id}-copy`;
                    return (
                      <article
                        key={paper.id}
                        className="flex flex-col justify-between gap-2 rounded-sm border border-paper-rule bg-paper-surface p-4 text-paper-ink shadow-xs"
                      >
                        <div className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono text-sky-800">
                              [{idx + 1}] {paper.source} · {paper.year ?? 'n.d.'}
                              {paper.doi ? ` · DOI ${paper.doi}` : ''}
                              {typeof paper.citationCount === 'number'
                                ? ` · ${paper.citationCount.toLocaleString()} cit.`
                                : ''}
                            </span>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => handleCopy(ck, copyText)}
                                className="inline-flex items-center gap-1 font-label text-[11px] text-slate-600 hover:text-sky-800"
                              >
                                {copiedKey === ck ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                                    <span className="text-emerald-700">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" />
                                    <span>{defaultCitationFormat}</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => onToggleSavePaper(paper)}
                                className={`inline-flex items-center gap-1 font-label text-[11px] ${
                                  isSaved
                                    ? 'text-sky-800 font-medium'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {isSaved ? (
                                  <BookmarkCheck className="h-3.5 w-3.5" />
                                ) : (
                                  <Bookmark className="h-3.5 w-3.5" />
                                )}
                                <span>{isSaved ? 'Saved' : 'Save'}</span>
                              </button>
                            </div>
                          </div>
                          <h3 className="font-headline text-[17px] font-semibold leading-snug text-paper-ink">
                            {paper.title}
                          </h3>
                          <p className="font-body text-[12px] text-paper-muted">
                            {paper.authors.join(', ')} — <em>{paper.journal}</em>
                          </p>
                          {paper.abstract && (
                            <p className="line-clamp-3 font-body text-[12px] leading-relaxed text-slate-700">
                              {paper.abstract}
                            </p>
                          )}
                        </div>
                        <a
                          href={paper.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex w-fit items-center gap-1 border-t border-paper-rule pt-2 font-label text-[12px] font-medium text-sky-700 hover:underline"
                        >
                          <span>Open source record</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Methodology, Limitations & Related Research */}
          <div className="grid grid-cols-1 gap-8 border-t border-dark-outline-variant pt-7 lg:grid-cols-2">
            <section className="flex flex-col gap-3">
              <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
                Methodology & Limitations
              </h2>
              <p className="font-body text-[13px] leading-relaxed text-dark-on-surface-variant">
                {result.methodology}
              </p>
              {result.limitations.length > 0 && (
                <ul className="flex flex-col gap-1.5 border-t border-dark-outline-variant pt-3 font-body text-[12px] text-dark-on-surface-variant">
                  {result.limitations.map((lim, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-warning">•</span>
                      <span>{lim}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-3 lg:border-l lg:border-dark-outline-variant lg:pl-8">
              <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
                Related Research Directions
              </h2>
              {result.relatedQuestions.length === 0 ? (
                <p className="font-body text-[13px] text-dark-on-surface-variant">
                  Submit a refined follow-up query above to explore adjacent evidence.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-dark-outline-variant border-y border-dark-outline-variant">
                  {result.relatedQuestions.map((rq, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setDraftQuery(rq);
                        onRunQuery(rq);
                      }}
                      className="flex items-center justify-between gap-2 px-1 py-3 text-left font-body text-[13px] text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container-low/60 hover:text-dark-on-surface"
                    >
                      <span>{rq}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-dark-primary" />
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Collapsed-by-Default Technical Details & Provider Diagnostics */}
          <section className="border-y border-dark-outline-variant">
            <button
              type="button"
              onClick={() => setShowTechnicalDetails((prev) => !prev)}
              aria-expanded={showTechnicalDetails}
              className="flex w-full items-center justify-between gap-3 px-1 py-3.5 text-left transition-colors hover:bg-dark-surface-container-low/50"
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <ShieldCheck
                  className={`h-4 w-4 ${validation?.passed !== false ? 'text-success' : 'text-warning'}`}
                />
                <span className="font-title text-[14px] font-semibold text-dark-on-surface">
                  Technical Details & Provider Diagnostics
                </span>
                <span className="font-mono text-[11px] tabular-nums text-dark-on-surface-variant">
                  {result.providerStatuses.length} queried
                  {filteredOutCount > 0 ? ` · ${filteredOutCount} filtered out` : ''}
                  {validation ? ` · ${validation.corrections.length} audits` : ''}
                </span>
              </div>
              {showTechnicalDetails ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-dark-on-surface-variant" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-dark-on-surface-variant" />
              )}
            </button>

            {showTechnicalDetails && (
              <div className="flex flex-col gap-6 border-t border-dark-outline-variant py-5">
                {/* Execution Plan Summary */}
                {result.executionPlan && (
                  <div className="flex flex-col gap-3">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-dark-on-surface-variant">
                      Execution Plan
                    </h3>
                    <div className="grid grid-cols-2 gap-px border border-dark-outline-variant bg-dark-outline-variant sm:grid-cols-3 lg:grid-cols-6">
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Intent</div>
                        <div className="font-mono text-[12px] font-medium text-dark-primary">
                          {result.executionPlan.intent}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Response Kind</div>
                        <div className="font-mono text-[12px] font-medium text-dark-on-surface">
                          {result.executionPlan.responseKind}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Domain</div>
                        <div className="font-mono text-[12px] text-dark-on-surface">
                          {result.executionPlan.domain}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Time Scope</div>
                        <div className="font-mono text-[12px] text-dark-on-surface">
                          {result.executionPlan.timeScope}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Evidence Type</div>
                        <div className="font-mono text-[12px] text-dark-on-surface">
                          {result.executionPlan.evidenceType}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Filtered Out</div>
                        <div className="font-mono text-[12px] tabular-nums text-dark-on-surface">
                          {filteredOutCount}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 font-mono text-[11px] sm:grid-cols-2">
                      <div className="border border-dark-outline-variant bg-dark-surface-container-low px-3 py-2">
                        <span className="text-dark-on-surface-variant">Selected providers: </span>
                        <span className="text-success">
                          {result.executionPlan.selectedProviders.length > 0
                            ? result.executionPlan.selectedProviders.join(', ')
                            : 'none'}
                        </span>
                      </div>
                      <div className="border border-dark-outline-variant bg-dark-surface-container-low px-3 py-2">
                        <span className="text-dark-on-surface-variant">Excluded providers: </span>
                        <span className="text-dark-on-surface-variant">
                          {result.executionPlan.excludedProviders.length > 0
                            ? result.executionPlan.excludedProviders.join(', ')
                            : 'none'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Provider Execution Matrix */}
                <div className="flex flex-col gap-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-dark-on-surface-variant">
                      Provider Execution Matrix
                    </h3>
                    <span className="font-mono text-[11px] text-dark-on-surface-variant">
                      {result.providerStatuses.length} queried
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-px border border-dark-outline-variant bg-dark-outline-variant sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {result.providerStatuses.map((ps) => {
                      const meta = STATUS_META[ps.status];
                      const StatusIcon = meta.Icon;
                      return (
                        <div
                          key={ps.provider}
                          className="flex flex-col gap-1 bg-dark-surface-container-low px-3.5 py-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-label text-[12px] font-medium text-dark-on-surface">
                              {ps.label}
                            </span>
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase ${meta.colorClass}`}
                            >
                              <StatusIcon className="h-3 w-3" />
                              <span>{meta.label}</span>
                            </span>
                          </div>
                          <span className="truncate font-mono text-[11px] tabular-nums text-dark-on-surface-variant">
                            {ps.recordCount} records
                            {ps.latencyMs ? ` · ${ps.latencyMs}ms` : ''}
                            {ps.cached ? ' · cached' : ''}
                          </span>
                          {ps.message && (
                            <span className="line-clamp-2 font-body text-[11px] text-dark-on-surface-variant/85">
                              {ps.message}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Evidence Provenance Ledger */}
                {evidenceItems.length > 0 && (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-dark-on-surface-variant">
                        Evidence Provenance Classification
                      </h3>
                      <span className="font-mono text-[11px] text-dark-on-surface-variant">
                        {evidenceItems.length} classified records
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-px border border-dark-outline-variant bg-dark-outline-variant sm:grid-cols-2 lg:grid-cols-3">
                      {evidenceItems.map((ev) => {
                        const evMeta = EVIDENCE_KIND_META[ev.kind];
                        return (
                          <div
                            key={ev.id}
                            className="flex flex-col gap-1 bg-dark-surface-container-low px-3.5 py-3"
                          >
                            <span className={`font-mono text-[10px] font-semibold uppercase tracking-wide ${evMeta.colorClass}`}>
                              {evMeta.label}
                            </span>
                            <span className="font-title text-[12px] font-medium text-dark-on-surface">
                              {ev.label}
                            </span>
                            <span className="font-body text-[11px] leading-snug text-dark-on-surface-variant">
                              {ev.detail}
                            </span>
                            <span className="font-mono text-[10px] text-dark-on-surface-variant/75">
                              Source: {ev.source}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Validation & Self-Correction Ledger */}
                {validation && (
                  <div className="flex flex-col gap-3">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-dark-on-surface-variant">
                      Validation & Self-Correction Report
                    </h3>
                    <div className="grid grid-cols-2 gap-px border border-dark-outline-variant bg-dark-outline-variant sm:grid-cols-3 lg:grid-cols-5">
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Duplicates Removed</div>
                        <div className="font-mono text-[16px] font-semibold tabular-nums text-dark-on-surface">
                          {validation.duplicatesRemoved}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Missing Abstracts</div>
                        <div className="font-mono text-[16px] font-semibold tabular-nums text-dark-on-surface">
                          {validation.missingValuesDetected}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Charts Rejected</div>
                        <div className="font-mono text-[16px] font-semibold tabular-nums text-dark-on-surface">
                          {validation.invalidChartsRejected}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Unit Conversions</div>
                        <div className="font-mono text-[16px] font-semibold tabular-nums text-dark-on-surface">
                          {validation.unitConversionsApplied}
                        </div>
                      </div>
                      <div className="bg-dark-surface-container-low px-3 py-2.5">
                        <div className="font-mono text-[10px] text-dark-on-surface-variant">Temporal Coverage</div>
                        <div className="font-mono text-[14px] font-semibold tabular-nums text-dark-primary">
                          {validation.temporalCoverage || '—'}
                        </div>
                      </div>
                    </div>

                    {hasCorrections ? (
                      <div className="flex flex-col divide-y divide-dark-outline-variant border-y border-dark-outline-variant">
                        {validation.corrections.map((c) => (
                          <div
                            key={c.id}
                            className="flex flex-col gap-1 bg-dark-surface-container-low/40 px-3 py-2.5"
                          >
                            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                              <span
                                className={
                                  c.severity === 'corrected'
                                    ? 'text-success'
                                    : c.severity === 'warning'
                                    ? 'text-warning'
                                    : 'text-dark-primary'
                                }
                              >
                                {c.severity.toUpperCase()}
                              </span>
                              <span className="text-dark-outline">·</span>
                              <span className="text-dark-on-surface-variant">{c.category}</span>
                              {c.originalValue && c.correctedValue && (
                                <>
                                  <span className="text-dark-outline">·</span>
                                  <span className="text-dark-secondary">
                                    {c.originalValue} → {c.correctedValue}
                                  </span>
                                </>
                              )}
                            </div>
                            <p className="font-body text-[12px] text-dark-on-surface">
                              <span className="font-medium">Detected:</span> {c.detected}
                            </p>
                            <p className="font-body text-[12px] text-dark-on-surface-variant">
                              <span className="font-medium text-dark-on-surface">Action:</span> {c.actionTaken}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="font-body text-[12px] text-dark-on-surface-variant">
                        No routing mismatches, duplicate records, or unit issues required automatic correction for this query.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
          );
        })()}
    </div>
  );
}

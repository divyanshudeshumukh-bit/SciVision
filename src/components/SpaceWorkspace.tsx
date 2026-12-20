import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { exportRowsToCsv, fetchExoplanetCatalog } from '../services/api';
import type {
  DynamicChartSpec,
  ExoplanetRecord,
  ProviderStatus,
  SavedDatasetRecord,
} from '../types/scivision';
import { DynamicChartCard } from './DynamicChartCard';

interface SpaceWorkspaceProps {
  externalFastApiUrl: string;
  onSaveDataset: (dataset: Omit<SavedDatasetRecord, 'savedAt'>) => void;
  onSaveChart: (chart: DynamicChartSpec, context?: string) => void;
}

const METHODS = ['All', 'Transit', 'Radial Velocity', 'Microlensing', 'Imaging', 'Astrometry'];

export function SpaceWorkspace({
  externalFastApiUrl,
  onSaveDataset,
  onSaveChart,
}: SpaceWorkspaceProps) {
  const [method, setMethod] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [exoplanets, setExoplanets] = useState<ExoplanetRecord[]>([]);
  const [selectedPlanetName, setSelectedPlanetName] = useState<string | null>(null);
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const loadExoplanets = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchExoplanetCatalog(
        { limit: 120, method, search: debouncedSearch },
        externalFastApiUrl,
        controller.signal
      );
      if (requestId !== requestIdRef.current) return;
      setExoplanets(res.exoplanets);
      setStatus(res.status);
      if (res.exoplanets.length > 0) {
        setSelectedPlanetName((prev) =>
          prev && res.exoplanets.some((p) => p.name === prev) ? prev : res.exoplanets[0].name
        );
      } else {
        setSelectedPlanetName(null);
      }
      if (res.status.status === 'failed') {
        setError(res.status.message || 'NASA Exoplanet Archive failed.');
      }
    } catch (err) {
      if (
        requestId !== requestIdRef.current ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to reach NASA Exoplanet Archive.');
      setExoplanets([]);
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [method, debouncedSearch, externalFastApiUrl]);

  useEffect(() => {
    void loadExoplanets();
  }, [loadExoplanets]);

  const scatterChart: DynamicChartSpec = useMemo(
    () => ({
      id: `nasa-exoplanet-scatter-${method}`,
      title: 'Orbital Period vs. Planetary Radius',
      description:
        'Live sample of confirmed exoplanets from the NASA Exoplanet Archive (Caltech/IPAC TAP, orbital periods < 1000 days).',
      kind: 'scatter',
      xKey: 'orbitalPeriodDays',
      xLabel: 'Orbital Period',
      xUnit: 'days',
      yKey: 'radiusEarth',
      yLabel: 'Radius',
      yUnit: 'R⊕',
      series: [{ key: 'radiusEarth', label: 'Planet Radius (R⊕)', color: '#22D3EE', unit: 'R⊕' }],
      source: 'NASA Exoplanet Archive (pscomppars)',
      data: exoplanets
        .filter(
          (p) =>
            p.orbitalPeriodDays !== null &&
            p.radiusEarth !== null &&
            p.orbitalPeriodDays < 1000 &&
            p.radiusEarth < 30
        )
        .map((p) => ({
          name: p.name,
          orbitalPeriodDays: p.orbitalPeriodDays,
          radiusEarth: p.radiusEarth,
        })),
    }),
    [exoplanets, method]
  );

  const methodChart: DynamicChartSpec = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of exoplanets) {
      counts.set(p.discoveryMethod, (counts.get(p.discoveryMethod) ?? 0) + 1);
    }
    return {
      id: 'nasa-discovery-methods',
      title: 'Sample Distribution by Discovery Method',
      description: 'Counts of confirmed exoplanets in the currently loaded NASA TAP query result.',
      kind: 'bar',
      xKey: 'method',
      xLabel: 'Discovery Method',
      yLabel: 'Exoplanets',
      yUnit: 'count',
      series: [{ key: 'count', label: 'Confirmed Worlds', color: '#14B8A6' }],
      source: 'NASA Exoplanet Archive (pscomppars)',
      data: Array.from(counts.entries()).map(([m, count]) => ({ method: m, count })),
    };
  }, [exoplanets]);

  const tableCols = [
    { key: 'name', label: 'Planet Name' },
    { key: 'radiusEarth', label: 'Radius (R⊕)' },
    { key: 'massEarth', label: 'Mass (M⊕)' },
    { key: 'orbitalPeriodDays', label: 'Period (d)' },
    { key: 'equilibriumTempK', label: 'Eq. Temp (K)' },
    { key: 'discoveryMethod', label: 'Method' },
    { key: 'discoveryYear', label: 'Year' },
  ];
  const tableRows = exoplanets.map((p) => ({
    name: p.name,
    radiusEarth: p.radiusEarth,
    massEarth: p.massEarth,
    orbitalPeriodDays: p.orbitalPeriodDays,
    equilibriumTempK: p.equilibriumTempK,
    discoveryMethod: p.discoveryMethod,
    discoveryYear: p.discoveryYear,
  }));

  const selectedPlanet =
    exoplanets.find((p) => p.name === selectedPlanetName) ?? exoplanets[0] ?? null;

  const starColor = (teff: number | null): string => {
    if (!teff) return '#fbbf24';
    if (teff < 3700) return '#f97316';
    if (teff < 5200) return '#fb923c';
    if (teff < 6000) return '#fde047';
    if (teff < 7500) return '#f8fafc';
    return '#93c5fd';
  };

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-dark-outline-variant pb-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] text-dark-primary">
            LIVE ASTRONOMY CATALOGUE · NASA / CALTECH TAP
          </span>
          <h1 className="font-headline text-[30px] font-semibold text-dark-on-surface">
            Space Research Workspace
          </h1>
          <p className="font-body text-[13px] text-dark-on-surface-variant">
            Confirmed exoplanet parameters queried live from the NASA Exoplanet Archive.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadExoplanets()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-label text-[12px] font-medium text-dark-on-surface hover:border-dark-primary disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Archive</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {METHODS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMethod(m)}
              className={`whitespace-nowrap rounded-lg border px-3 py-1.5 font-label text-[12px] font-medium transition-colors ${
                method === m
                  ? 'border-dark-primary bg-dark-primary-container/30 text-dark-primary'
                  : 'border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container-lowest px-3 py-1.5 focus-within:border-dark-primary">
          <Search className="h-4 w-4 text-dark-primary" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by planet name (e.g. Kepler)..."
            className="border-0 bg-transparent p-0 font-body text-[12px] text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:outline-none focus:ring-0"
          />
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 font-body text-[13px] text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex h-64 items-center justify-center gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low">
          <Loader2 className="h-6 w-6 animate-spin text-dark-primary" />
          <span className="font-body text-[13px] text-dark-on-surface-variant">
            Querying NASA Exoplanet Archive TAP service…
          </span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <DynamicChartCard
              chart={scatterChart}
              height={310}
              onSave={(c) => onSaveChart(c, `Exoplanets (${method})`)}
            />
            <DynamicChartCard
              chart={methodChart}
              height={310}
              onSave={(c) => onSaveChart(c, 'Exoplanet Discovery Methods')}
            />
          </div>

          {selectedPlanet && (
            <section className="grid grid-cols-1 items-center gap-6 border-y border-dark-outline-variant py-6 lg:grid-cols-12">
              <div className="sci-reticle-bg flex items-center justify-center rounded-lg border border-dark-outline-variant bg-[#050912] p-4 lg:col-span-5">
                <svg
                  viewBox="0 0 280 180"
                  className="h-44 w-full max-w-[300px]"
                  role="img"
                  aria-label={`Illustrative orbital diagram for ${selectedPlanet.name}`}
                >
                  <defs>
                    <radialGradient id="starGlow" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor={starColor(selectedPlanet.stellarTempK)} stopOpacity="0.95" />
                      <stop offset="55%" stopColor={starColor(selectedPlanet.stellarTempK)} stopOpacity="0.3" />
                      <stop offset="100%" stopColor={starColor(selectedPlanet.stellarTempK)} stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  {/* Reference 1 AU dashed circle for scale orientation */}
                  <ellipse
                    cx="140"
                    cy="90"
                    rx="115"
                    ry="56"
                    fill="none"
                    stroke="rgba(148,163,184,0.22)"
                    strokeDasharray="3 4"
                  />
                  {/* Derived relative orbit ring from log10(orbitalPeriodDays) */}
                  {(() => {
                    const p = Math.max(0.5, selectedPlanet.orbitalPeriodDays ?? 10);
                    const rx = Math.max(36, Math.min(118, 28 + Math.log10(p) * 32));
                    const ry = rx * 0.48;
                    const pr = Math.max(4, Math.min(14, (selectedPlanet.radiusEarth ?? 1.5) * 1.1 + 3));
                    return (
                      <>
                        <ellipse
                          cx="140"
                          cy="90"
                          rx={rx}
                          ry={ry}
                          fill="none"
                          stroke="#22d3ee"
                          strokeWidth="1.5"
                          strokeOpacity="0.85"
                        />
                        <circle cx="140" cy="90" r="24" fill="url(#starGlow)" />
                        <circle cx="140" cy="90" r="10" fill={starColor(selectedPlanet.stellarTempK)} />
                        <circle cx={140 + rx} cy="90" r={pr} fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1" />
                        <line
                          x1="140"
                          y1="90"
                          x2={140 + rx}
                          y2="90"
                          stroke="rgba(34,211,238,0.45)"
                          strokeWidth="1"
                          strokeDasharray="2 3"
                        />
                      </>
                    );
                  })()}
                  <text x="14" y="168" fill="#94a3b8" fontSize="9" fontFamily="Source Code Pro, monospace">
                    Illustrative log-period scale (not to physical linear scale)
                  </text>
                </svg>
              </div>
              <div className="flex flex-col gap-4 lg:col-span-7">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-dark-primary">
                    Selected Exoplanet · Data-Driven Schematic
                  </span>
                  <h2 className="mt-0.5 font-headline text-[26px] font-semibold text-dark-on-surface">
                    {selectedPlanet.name}
                  </h2>
                </div>
                <dl className="grid grid-cols-2 gap-px border border-dark-outline-variant bg-dark-outline-variant font-mono text-[12px] tabular-nums sm:grid-cols-4">
                  <div className="bg-dark-surface-container p-3">
                    <dt className="text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Radius</dt>
                    <dd className="mt-0.5 text-[15px] font-semibold text-dark-on-surface">
                      {selectedPlanet.radiusEarth ?? '—'} <span className="text-[11px] font-normal text-dark-primary">R⊕</span>
                    </dd>
                  </div>
                  <div className="bg-dark-surface-container p-3">
                    <dt className="text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Period</dt>
                    <dd className="mt-0.5 text-[15px] font-semibold text-dark-on-surface">
                      {selectedPlanet.orbitalPeriodDays ?? '—'} <span className="text-[11px] font-normal text-dark-secondary">d</span>
                    </dd>
                  </div>
                  <div className="bg-dark-surface-container p-3">
                    <dt className="text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Eq. Temp</dt>
                    <dd className="mt-0.5 text-[15px] font-semibold text-dark-on-surface">
                      {selectedPlanet.equilibriumTempK ?? '—'} <span className="text-[11px] font-normal text-amber-400">K</span>
                    </dd>
                  </div>
                  <div className="bg-dark-surface-container p-3">
                    <dt className="text-[9.5px] uppercase tracking-wider text-dark-on-surface-variant">Host Teff</dt>
                    <dd className="mt-0.5 text-[15px] font-semibold text-dark-on-surface">
                      {selectedPlanet.stellarTempK ?? '—'} <span className="text-[11px] font-normal text-dark-tertiary">K</span>
                    </dd>
                  </div>
                </dl>
                <p className="font-body text-[12px] leading-relaxed text-dark-on-surface-variant">
                  Orbit ring radius uses log₁₀(orbital period) and star tint maps host effective temperature (Teff). Discovery method: {selectedPlanet.discoveryMethod} ({selectedPlanet.discoveryYear ?? 'year n/a'}). Click any row in the catalogue below to inspect.
                </p>
              </div>
            </section>
          )}

          {tableRows.length > 0 && (
            <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
                    Confirmed Exoplanet Records ({tableRows.length})
                  </h2>
                  <span className="font-mono text-[11px] text-dark-on-surface-variant">
                    {status?.message ?? 'NASA Exoplanet Archive'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onSaveDataset({
                        id: `exoplanets-${method}-${Date.now()}`,
                        title: `NASA Exoplanets (${method})`,
                        source: 'NASA Exoplanet Archive',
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
                    onClick={() => exportRowsToCsv('nasa-exoplanets', tableCols, tableRows)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-dark-outline-variant bg-dark-surface-container px-2.5 py-1.5 font-label text-[11px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>
              <div className="max-h-[340px] overflow-auto rounded-lg border border-dark-outline-variant">
                <table className="w-full border-collapse text-left font-mono text-[12px] tabular-nums">
                  <thead className="sticky top-0 bg-dark-surface-container text-dark-on-surface-variant">
                    <tr>
                      {tableCols.map((c) => (
                        <th key={c.key} className="whitespace-nowrap border-b border-dark-outline-variant px-3.5 py-2 font-medium">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((r, i) => {
                      const isSel = selectedPlanet?.name === r.name;
                      return (
                        <tr
                          key={`${r.name}-${i}`}
                          onClick={() => setSelectedPlanetName(String(r.name))}
                          className={`cursor-pointer border-b border-dark-outline-variant/60 transition-colors ${
                            isSel
                              ? 'bg-dark-primary/10'
                              : 'hover:bg-dark-surface-container/50'
                          }`}
                        >
                          {tableCols.map((c) => (
                            <td key={c.key} className="whitespace-nowrap px-3.5 py-2 text-dark-on-surface">
                              {r[c.key as keyof typeof r] ?? '—'}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

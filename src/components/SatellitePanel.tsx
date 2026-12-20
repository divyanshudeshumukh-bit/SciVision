import { useState } from 'react';
import { AlertTriangle, ExternalLink, Info, RefreshCw, Satellite } from 'lucide-react';
import type { SatelliteFeedResponse } from '../types/scivision';
import { formatUtcShort, isDataStale } from '../utils/climateAdapters';

interface SatellitePanelProps {
  feed: SatelliteFeedResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function SatellitePanel({ feed, loading, error, onRefresh }: SatellitePanelProps) {
  const [selectedChannel, setSelectedChannel] = useState<'TIR-1' | 'WV' | 'VIS'>('TIR-1');
  const [selectedCoverage, setSelectedCoverage] = useState<'Asia Sector' | 'Full Disk'>('Asia Sector');
  const [imgFailed, setImgFailed] = useState(false);

  const products = feed?.products ?? [];
  const matching = products.filter(
    (p) => p.channel === selectedChannel && p.coverage === selectedCoverage
  );
  // Prefer INSAT-3DR (newer updates) when available, else INSAT-3D
  const activeProduct =
    matching.find((p) => p.satellite === 'INSAT-3DR' && p.available) ??
    matching.find((p) => p.available) ??
    matching[0] ??
    null;

  const stale = activeProduct ? isDataStale(activeProduct.lastModified, 120) : true;
  const mosdacStatus = feed?.statuses.find((s) => s.provider === 'mosdac');
  const imdStatus = feed?.statuses.find((s) => s.provider === 'imd_insat');

  const handleSelectChannel = (ch: 'TIR-1' | 'WV' | 'VIS') => {
    setSelectedChannel(ch);
    setImgFailed(false);
  };
  const handleSelectCoverage = (cov: 'Asia Sector' | 'Full Disk') => {
    setSelectedCoverage(cov);
    setImgFailed(false);
  };

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dark-outline-variant pb-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 font-mono text-[11px] text-dark-tertiary">
            <Satellite className="h-3.5 w-3.5" />
            <span>Geostationary Satellite Observations · IMD INSAT-3D / 3DR</span>
          </div>
          <h2 className="font-headline text-[22px] font-semibold text-dark-on-surface">
            Thermal Infrared, Water Vapour & Visible Imagery
          </h2>
          <p className="max-w-2xl font-body text-[12px] text-dark-on-surface-variant">
            Real public quick-look satellite imagery proxied from India Meteorological Department (IMD). Strictly separated from numerical weather-model clouds and composite radar.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setImgFailed(false);
            onRefresh();
          }}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 font-label text-[12px] text-dark-on-surface hover:border-dark-primary disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Imagery</span>
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-dark-surface-container p-1">
          {(
            [
              { id: 'TIR-1', label: 'Thermal IR (10.8 µm)' },
              { id: 'WV', label: 'Water Vapour (6.8 µm)' },
              { id: 'VIS', label: 'Visible (0.65 µm)' },
            ] as const
          ).map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => handleSelectChannel(ch.id)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 font-label text-[11px] font-medium transition-colors ${
                selectedChannel === ch.id
                  ? 'bg-dark-surface-container-highest text-dark-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-dark-surface-container p-1">
          {(['Asia Sector', 'Full Disk'] as const).map((cov) => (
            <button
              key={cov}
              type="button"
              onClick={() => handleSelectCoverage(cov)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 font-label text-[11px] font-medium transition-colors ${
                selectedCoverage === cov
                  ? 'bg-dark-surface-container-highest text-dark-on-surface'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              {cov}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/20 p-3 font-body text-[12px] text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main imagery + metadata split */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <div className="flex flex-col overflow-hidden rounded-lg border border-dark-outline-variant bg-[#04070d] lg:col-span-8">
          {activeProduct && activeProduct.available && !imgFailed ? (
            <img
              src={`${activeProduct.imageUrl}?t=${encodeURIComponent(activeProduct.lastModified || feed?.retrievedAt || '')}`}
              alt={activeProduct.title}
              onError={() => setImgFailed(true)}
              className="max-h-[480px] w-full object-contain bg-[#04070d]"
            />
          ) : (
            <div className="flex h-[320px] flex-col items-center justify-center gap-2 p-6 text-center">
              <Satellite className="h-7 w-7 text-dark-on-surface-variant/60" />
              <p className="font-body text-[13px] text-dark-on-surface">
                {loading ? 'Checking live IMD satellite feeds…' : 'Satellite imagery currently unavailable'}
              </p>
              <p className="max-w-sm font-body text-[11px] text-dark-on-surface-variant">
                SciVision does not fabricate or substitute synthetic infrared or cloud images when upstream feeds fail.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-4 lg:col-span-4">
          {activeProduct ? (
            <div className="flex flex-col gap-3">
              <div>
                <div className="font-mono text-[10px] text-dark-primary">
                  {activeProduct.satellite} · {activeProduct.channel} ({activeProduct.wavelength})
                </div>
                <h3 className="font-title text-[15px] font-semibold text-dark-on-surface">
                  {activeProduct.title}
                </h3>
              </div>

              <dl className="grid grid-cols-1 gap-2 border-y border-dark-outline-variant py-3 font-mono text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-dark-on-surface-variant">Observation Timestamp</dt>
                  <dd className={`tabular-nums ${stale ? 'text-amber-300' : 'text-emerald-400'}`}>
                    {formatUtcShort(activeProduct.lastModified)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-dark-on-surface-variant">Freshness</dt>
                  <dd className={stale ? 'text-amber-300' : 'text-emerald-400'}>
                    {stale ? 'Stale (>2h old)' : 'Recent'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-dark-on-surface-variant">Coverage</dt>
                  <dd className="text-dark-on-surface">{activeProduct.coverage}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-dark-on-surface-variant">Resolution</dt>
                  <dd className="text-right text-dark-on-surface">{activeProduct.spatialResolution}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-dark-on-surface-variant">Processing</dt>
                  <dd className="text-right text-dark-on-surface">Quick-look JPEG</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-dark-on-surface-variant">Data Class</dt>
                  <dd className="text-dark-on-surface">Original Observation</dd>
                </div>
              </dl>

              <div className="flex items-start gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container p-3 font-body text-[11px] leading-relaxed text-dark-on-surface-variant">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dark-tertiary" />
                <span>{activeProduct.caveat}</span>
              </div>

              <a
                href={activeProduct.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-fit items-center gap-1.5 font-mono text-[11px] text-dark-primary hover:underline"
              >
                <span>Open IMD Source Image</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ) : (
            <p className="font-body text-[12px] text-dark-on-surface-variant">
              Loading satellite metadata…
            </p>
          )}

          {/* Honest Provider Access Summary */}
          <div className="flex flex-col gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container p-3 font-body text-[11px]">
            <div className="font-title text-[12px] font-semibold text-dark-on-surface">
              Indian Satellite & Global IR Access Status
            </div>
            <div className="flex flex-col gap-1.5 text-dark-on-surface-variant">
              <div>
                <span className="font-mono text-emerald-400">IMD INSAT-3D/3DR:</span>{' '}
                {imdStatus?.message ?? 'Live quick-look imagery.'}
              </div>
              <div>
                <span className="font-mono text-amber-300">ISRO MOSDAC:</span>{' '}
                {mosdacStatus?.message ??
                  'Requires registered account for calibrated HDF5/GeoTIFF datasets.'}
              </div>
              <div>
                <span className="font-mono text-amber-300">INSAT-3DS / RainViewer IR:</span>{' '}
                INSAT-3DS public quick-look URL returned HTTP 404. RainViewer returned{' '}
                <span className="font-mono tabular-nums text-dark-on-surface">
                  {feed?.rainViewerIrFrames.length ?? 0}
                </span>{' '}
                global IR frames on the current public feed.
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

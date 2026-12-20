import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { checkBackendHealth } from '../services/api';
import type { AppSettings, HealthResponse } from '../types/scivision';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onReplaySplash: () => void;
  onExportBackup: () => void;
  onClearHistory: () => void;
  onHealthChange: (healthy: boolean) => void;
}

export function SettingsView({
  settings,
  onUpdateSettings,
  onResetSettings,
  onReplaySplash,
  onExportBackup,
  onClearHistory,
  onHealthChange,
}: SettingsViewProps) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [apiUrlDraft, setApiUrlDraft] = useState(settings.externalFastApiUrl);
  const [apiUrlError, setApiUrlError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setApiUrlDraft(settings.externalFastApiUrl);
    setApiUrlError(null);
  }, [settings.externalFastApiUrl]);

  const handleSaveEndpoint = () => {
    const trimmed = apiUrlDraft.trim();
    if (!trimmed) {
      setApiUrlError(null);
      onUpdateSettings({ externalFastApiUrl: '' });
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setApiUrlError('Endpoint URL must start with http:// or https://.');
        return;
      }
      setApiUrlError(null);
      onUpdateSettings({ externalFastApiUrl: trimmed.replace(/\/+$/, '') });
    } catch {
      setApiUrlError('Please enter a valid URL (e.g., https://your-fastapi-service.example.com).');
    }
  };

  const runHealthCheck = async (targetUrl?: string) => {
    setChecking(true);
    setHealthError(null);
    try {
      const res = await checkBackendHealth(targetUrl ?? settings.externalFastApiUrl);
      setHealth(res);
      onHealthChange(true);
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : 'Unable to reach API backend.');
      onHealthChange(false);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void runHealthCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.externalFastApiUrl]);

  const providerList: {
    key: keyof AppSettings['providers'];
    label: string;
    desc: string;
  }[] = [
    { key: 'openalex', label: 'OpenAlex Scholarly Works', desc: 'Broad multidisciplinary publications, DOIs, and citation counts' },
    { key: 'pubmed', label: 'PubMed / NCBI', desc: 'Biology, genetics, molecular science, and biomedical literature' },
    { key: 'europe_pmc', label: 'Europe PMC', desc: 'Open-access life sciences and biomedical literature repository' },
    { key: 'crossref', label: 'Crossref Metadata', desc: 'DOI registry metadata and multidisciplinary bibliographic records' },
    { key: 'arxiv', label: 'arXiv Preprints', desc: 'Physics, astronomy, mathematics, engineering, and computing' },
    { key: 'nasa_exoplanets', label: 'NASA Exoplanet Archive', desc: 'Live Caltech/IPAC confirmed exoplanet parameters' },
    { key: 'open_meteo', label: 'Open-Meteo ERA5', desc: 'Historical climate reanalysis temperature and precipitation series' },
    { key: 'pubchem', label: 'PubChem PUG REST', desc: 'Molecular formulas, weights, IUPAC names, and chemical properties' },
    { key: 'uniprot', label: 'UniProtKB Proteins', desc: 'Reviewed protein entries, organisms, gene names, and sequence lengths' },
  ];

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div className="flex flex-col gap-1 border-b border-dark-outline-variant pb-4">
        <span className="font-mono text-[11px] text-dark-primary">
          SYSTEM PREFERENCES
        </span>
        <h1 className="font-headline text-[30px] font-semibold text-dark-on-surface">
          Settings & Backend Diagnostics
        </h1>
      </div>

      {/* Live Backend Health */}
      <section className="flex flex-col gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
              Backend API & Provider Connectivity
            </h2>
            <p className="font-body text-[12px] text-dark-on-surface-variant">
              Live check against {settings.externalFastApiUrl.trim() || 'integrated /api server'}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runHealthCheck()}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 font-label text-[12px] text-dark-on-surface hover:border-dark-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>Check Status</span>
          </button>
        </div>

        {healthError && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/20 p-3 font-body text-[13px] text-rose-200">
            <XCircle className="h-4 w-4 shrink-0" />
            <span>{healthError}</span>
          </div>
        )}

        {health && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-4 text-[12px]">
              <span className="inline-flex items-center gap-1.5 font-mono text-success">
                <CheckCircle2 className="h-4 w-4" />
                {health.service} ({health.runtime})
              </span>
              <span className="font-mono text-dark-on-surface-variant">
                Gemini Synthesis:{' '}
                <span className={health.geminiConfigured ? 'text-success' : 'text-warning'}>
                  {health.geminiConfigured ? 'Configured' : 'Key not set'}
                </span>
              </span>
              {health.cache && (
                <span className="font-mono text-dark-on-surface-variant">
                  Cache:{' '}
                  <span className="text-dark-primary">
                    {health.cache.entries} entries · {health.cache.hits} hits · {health.cache.misses} misses
                  </span>
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {health.providers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-2 text-[12px]"
                >
                  <span className="truncate font-body text-dark-on-surface">{p.name}</span>
                  <span
                    className={`font-mono text-[11px] ${
                      p.live ? 'text-success' : 'text-warning'
                    }`}
                  >
                    {p.live ? 'Ready' : 'Offline'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Optional External Python/FastAPI Base URL */}
      <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
        <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
          External FastAPI Backend Endpoint (Optional)
        </h2>
        <p className="font-body text-[13px] text-dark-on-surface-variant">
          Leave blank to use the built-in SciVision Express API. If you host a
          separate Python + FastAPI backend exposing the same <code>/api/*</code>{' '}
          endpoints, enter its base URL below.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={apiUrlDraft}
            onChange={(e) => setApiUrlDraft(e.target.value)}
            placeholder="https://your-fastapi-service.example.com"
            className="flex-1 rounded-lg border border-dark-outline-variant bg-dark-surface-container-lowest px-3 py-2 font-mono text-[13px] text-dark-on-surface placeholder:text-dark-on-surface-variant/60 focus:border-dark-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSaveEndpoint}
            className="rounded-lg bg-dark-primary px-4 py-2 font-label text-[12px] font-semibold text-dark-on-primary hover:bg-dark-secondary hover:text-dark-on-secondary"
          >
            Save Endpoint
          </button>
        </div>
        {apiUrlError && (
          <p role="alert" className="font-body text-[12px] text-rose-300">
            {apiUrlError}
          </p>
        )}
      </section>

      {/* Active Scientific Providers */}
      <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
        <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
          Default Scientific Providers
        </h2>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {providerList.map((p) => (
            <label
              key={p.key}
              className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-dark-outline-variant bg-dark-surface-container p-3.5"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-title text-[13px] font-medium text-dark-on-surface">
                  {p.label}
                </span>
                <span className="font-body text-[12px] text-dark-on-surface-variant">
                  {p.desc}
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.providers[p.key]}
                onChange={(e) =>
                  onUpdateSettings({
                    providers: {
                      ...settings.providers,
                      [p.key]: e.target.checked,
                    },
                  })
                }
                className="mt-0.5 h-4 w-4 accent-dark-primary"
              />
            </label>
          ))}
        </div>
      </section>

      {/* Interface & Citation Preferences */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="flex flex-col gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
          <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
            Interface & Citations
          </h2>
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="font-body text-[13px] text-dark-on-surface-variant">
              Show opening animation on launch
            </span>
            <input
              type="checkbox"
              checked={settings.showOpeningAnimation}
              onChange={(e) =>
                onUpdateSettings({ showOpeningAnimation: e.target.checked })
              }
              className="h-4 w-4 accent-dark-primary"
            />
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="font-body text-[13px] text-dark-on-surface-variant">
              Default citation format
            </span>
            <select
              value={settings.defaultCitationFormat}
              onChange={(e) =>
                onUpdateSettings({
                  defaultCitationFormat:
                    e.target.value === 'BibTeX' ? 'BibTeX' : 'APA',
                })
              }
              className="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 font-mono text-[12px] text-dark-on-surface"
            >
              <option value="APA">APA</option>
              <option value="BibTeX">BibTeX</option>
            </select>
          </label>
          <button
            type="button"
            onClick={onReplaySplash}
            className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-label text-[12px] text-dark-on-surface hover:border-dark-primary"
          >
            <Play className="h-3.5 w-3.5 text-dark-primary" />
            <span>Replay opening animation</span>
          </button>
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-6">
          <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
            Local Data Management
          </h2>
          <p className="font-body text-[13px] text-dark-on-surface-variant">
            Export your saved research, references, and history as JSON, or clear locally cached sessions.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-label text-[12px] text-dark-on-surface hover:border-dark-primary"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON Backup</span>
            </button>
            <button
              type="button"
              onClick={onResetSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-label text-[12px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Preferences</span>
            </button>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3.5 py-2 font-label text-[12px] text-dark-on-surface-variant hover:border-rose-400 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear History</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-1.5 text-[12px]">
                <span className="font-body text-rose-200">Clear all?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="font-label font-semibold text-rose-300 hover:underline"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="font-label text-dark-on-surface-variant hover:text-dark-on-surface"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

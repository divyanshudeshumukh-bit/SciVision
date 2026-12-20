import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Copy,
  Download,
  ExternalLink,
  Search,
  Trash2,
} from 'lucide-react';
import {
  exportRowsToCsv,
  formatPaperApa,
} from '../services/api';
import type {
  ResearchResponse,
  SavedDatasetRecord,
  SavedVisualisationRecord,
  ScientificPaper,
} from '../types/scivision';
import { DynamicChartCard } from './DynamicChartCard';

interface HistoryViewProps {
  history: ResearchResponse[];
  savedResultIds: string[];
  onOpenItem: (item: ResearchResponse) => void;
  onToggleSave: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryView({
  history,
  savedResultIds,
  onOpenItem,
  onToggleSave,
  onDeleteItem,
  onClearAll,
}: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        h.query.toLowerCase().includes(q) ||
        h.primaryDiscipline.toLowerCase().includes(q) ||
        h.overview.toLowerCase().includes(q)
    );
  }, [history, search]);

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-dark-outline-variant pb-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] text-dark-primary">
            RESEARCH HISTORY
          </span>
          <h1 className="font-headline text-[30px] font-semibold text-dark-on-surface">
            Previous Research Sessions
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container-lowest px-3 py-1.5 focus-within:border-dark-primary">
            <Search className="h-4 w-4 text-dark-primary" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search history..."
              className="border-0 bg-transparent p-0 font-body text-[13px] text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:outline-none focus:ring-0"
            />
          </div>

          {history.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 font-label text-[12px] text-dark-on-surface-variant hover:border-rose-400 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear History</span>
            </button>
          )}

          {confirmClear && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-1.5 text-[12px]">
              <span className="font-body text-rose-200">Clear all?</span>
              <button
                type="button"
                onClick={() => {
                  onClearAll();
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
      </div>

      {filtered.length === 0 ? (
        <div className="border-y border-dark-outline-variant py-12 text-center font-body text-[14px] text-dark-on-surface-variant">
          {history.length === 0
            ? 'No research sessions recorded yet. Run an inquiry in Universal Research to populate history.'
            : 'No sessions match your search query.'}
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-dark-outline-variant border-y border-dark-outline-variant">
          {filtered.map((item) => {
            const isSaved = savedResultIds.includes(item.id);
            return (
              <div
                key={item.id}
                className="flex flex-col gap-2 py-5 px-2 transition-colors hover:bg-dark-surface-container-low/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-dark-secondary">
                    {item.primaryDiscipline} · {item.papers.length} papers ·{' '}
                    {item.charts.length} charts · {item.status ?? item.overallStatus}
                  </span>
                  <span className="font-mono tabular-nums text-dark-on-surface-variant">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenItem(item)}
                  className="text-left font-headline text-[20px] font-semibold text-dark-on-surface hover:text-dark-primary"
                >
                  {item.query}
                </button>
                <p className="line-clamp-2 max-w-4xl font-body text-[13px] text-dark-on-surface-variant">
                  {item.overview}
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="font-label text-[12px] font-medium text-dark-primary hover:underline"
                  >
                    Open dossier
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleSave(item.id)}
                    className="font-label text-[12px] text-dark-on-surface-variant hover:text-dark-primary"
                  >
                    {isSaved ? 'Remove bookmark' : 'Save result'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    className="inline-flex items-center gap-1 font-label text-[12px] text-dark-on-surface-variant hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface SavedViewProps {
  history: ResearchResponse[];
  savedResultIds: string[];
  savedPapers: ScientificPaper[];
  savedDatasets: SavedDatasetRecord[];
  savedCharts: SavedVisualisationRecord[];
  onOpenResult: (item: ResearchResponse) => void;
  onToggleSaveResult: (id: string) => void;
  onToggleSavePaper: (paper: ScientificPaper) => void;
  onRemoveDataset: (id: string) => void;
  onRemoveChart: (id: string) => void;
}

export function SavedView({
  history,
  savedResultIds,
  savedPapers,
  savedDatasets,
  savedCharts,
  onOpenResult,
  onToggleSaveResult,
  onToggleSavePaper,
  onRemoveDataset,
  onRemoveChart,
}: SavedViewProps) {
  const [tab, setTab] = useState<'results' | 'references' | 'datasets' | 'charts'>('results');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const savedResults = history.filter((h) => savedResultIds.includes(h.id));

  const handleCopyApa = async (paper: ScientificPaper) => {
    try {
      await navigator.clipboard.writeText(formatPaperApa(paper));
      setCopiedId(paper.id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-dark-outline-variant pb-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] text-dark-primary">
            SAVED RESEARCH
          </span>
          <h1 className="font-headline text-[30px] font-semibold text-dark-on-surface">
            Bookmarked Evidence & Outputs
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1 border-b border-dark-outline-variant">
          {(
            [
              { id: 'results', label: `Results (${savedResults.length})` },
              { id: 'references', label: `References (${savedPapers.length})` },
              { id: 'datasets', label: `Datasets (${savedDatasets.length})` },
              { id: 'charts', label: `Visualisations (${savedCharts.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-2 font-label text-[12px] font-medium transition-colors ${
                tab === t.id
                  ? 'border-dark-primary text-dark-primary'
                  : 'border-transparent text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'results' &&
        (savedResults.length === 0 ? (
          <EmptyState text="No saved research results yet. Open Universal Research and click Save Result." />
        ) : (
          <div className="grid grid-cols-1 gap-px border border-dark-outline-variant bg-dark-outline-variant md:grid-cols-2">
            {savedResults.map((res) => (
              <div
                key={res.id}
                className="flex flex-col gap-2.5 bg-dark-surface-container-low p-5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-dark-primary">
                    {res.primaryDiscipline}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleSaveResult(res.id)}
                    className="inline-flex items-center gap-1 font-label text-dark-on-surface-variant hover:text-rose-300"
                  >
                    <BookmarkCheck className="h-3.5 w-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenResult(res)}
                  className="text-left font-headline text-[19px] font-semibold text-dark-on-surface hover:text-dark-primary"
                >
                  {res.query}
                </button>
                <p className="line-clamp-3 font-body text-[13px] text-dark-on-surface-variant">
                  {res.overview}
                </p>
              </div>
            ))}
          </div>
        ))}

      {tab === 'references' &&
        (savedPapers.length === 0 ? (
          <EmptyState text="No saved references yet. Bookmark papers from Universal Research or Reference Research." />
        ) : (
          <div className="flex flex-col divide-y divide-dark-outline-variant border-y border-dark-outline-variant">
            {savedPapers.map((paper) => (
              <div
                key={paper.id}
                className="flex flex-col gap-2 py-5 px-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-dark-secondary">
                    {paper.source} · {paper.year ?? 'n.d.'}
                    {paper.doi ? ` · DOI ${paper.doi}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleSavePaper(paper)}
                    className="font-label text-dark-on-surface-variant hover:text-rose-300"
                  >
                    Remove
                  </button>
                </div>
                <h3 className="font-title text-[15px] font-semibold text-dark-on-surface">
                  {paper.title}
                </h3>
                <p className="font-body text-[12px] text-dark-on-surface-variant">
                  {paper.authors.join(', ')} — <em>{paper.journal}</em>
                </p>
                <div className="flex items-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyApa(paper)}
                    className="inline-flex items-center gap-1 font-label text-[12px] text-dark-on-surface-variant hover:text-dark-primary"
                  >
                    {copiedId === paper.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-success" />
                        <span className="text-success">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy APA</span>
                      </>
                    )}
                  </button>
                  <a
                    href={paper.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-label text-[12px] text-dark-primary hover:underline"
                  >
                    <span>Open source</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        ))}

      {tab === 'datasets' &&
        (savedDatasets.length === 0 ? (
          <EmptyState text="No saved datasets yet. Save a table from Climate Research, Space Research, or Universal Research." />
        ) : (
          <div className="grid grid-cols-1 gap-px border border-dark-outline-variant bg-dark-outline-variant md:grid-cols-2">
            {savedDatasets.map((ds) => (
              <div
                key={ds.id}
                className="flex flex-col gap-3 bg-dark-surface-container-low p-5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-dark-secondary">{ds.source}</span>
                  <button
                    type="button"
                    onClick={() => onRemoveDataset(ds.id)}
                    className="font-label text-dark-on-surface-variant hover:text-rose-300"
                  >
                    Remove
                  </button>
                </div>
                <h3 className="font-title text-[16px] font-semibold text-dark-on-surface">
                  {ds.title}
                </h3>
                <span className="font-mono text-[12px] tabular-nums text-dark-on-surface-variant">
                  {ds.rows.length} rows · {ds.columns.length} columns
                </span>
                <button
                  type="button"
                  onClick={() => exportRowsToCsv(ds.id, ds.columns, ds.rows)}
                  className="inline-flex w-fit items-center gap-1.5 border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 font-label text-[12px] text-dark-primary hover:border-dark-primary"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            ))}
          </div>
        ))}

      {tab === 'charts' &&
        (savedCharts.length === 0 ? (
          <EmptyState text="No saved visualisations yet. Click Save on any interactive chart." />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {savedCharts.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-1 text-[11px]">
                  <span className="truncate font-mono text-dark-on-surface-variant">
                    {item.contextQuery || 'Saved visualisation'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveChart(item.id)}
                    className="font-label text-dark-on-surface-variant hover:text-rose-300"
                  >
                    Remove
                  </button>
                </div>
                <DynamicChartCard chart={item.chart} height={270} isSaved />
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="border-y border-dark-outline-variant py-12 text-center font-body text-[14px] text-dark-on-surface-variant">
      {text}
    </div>
  );
}

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Search,
} from 'lucide-react';
import {
  formatPaperApa,
  formatPaperBibtex,
  searchLiveReferences,
} from '../services/api';
import type { ProviderStatus, ScientificPaper } from '../types/scivision';

interface ReferenceWorkspaceProps {
  externalFastApiUrl: string;
  savedPaperIds: Set<string>;
  onToggleSavePaper: (paper: ScientificPaper) => void;
}

const SOURCES = ['All', 'OpenAlex', 'PubMed', 'Europe PMC', 'Crossref', 'arXiv'] as const;

export function ReferenceWorkspace({
  externalFastApiUrl,
  savedPaperIds,
  onToggleSavePaper,
}: ReferenceWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<(typeof SOURCES)[number]>('All');
  const [papers, setPapers] = useState<ScientificPaper[]>([]);
  const [statuses, setStatuses] = useState<ProviderStatus[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleSearch = async (e?: FormEvent, presetQuery?: string) => {
    e?.preventDefault();
    const effective = (presetQuery ?? query).trim();
    if (effective.length < 2) return;
    if (presetQuery) setQuery(presetQuery);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    setHasSearched(true);
    try {
      const res = await searchLiveReferences(effective, externalFastApiUrl, controller.signal);
      if (requestId !== requestIdRef.current) return;
      setPapers(res.papers);
      setStatuses(res.providerStatuses);
    } catch (err) {
      if (
        requestId !== requestIdRef.current ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Reference search failed.');
      setPapers([]);
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  const filtered = papers.filter((p) =>
    sourceFilter === 'All' ? true : p.source === sourceFilter
  );

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div className="flex flex-col gap-1 border-b border-dark-outline-variant pb-4">
        <span className="font-mono text-[11px] text-dark-primary">
          LIVE SCHOLARLY SEARCH · OPENALEX · PUBMED · EUROPE PMC · CROSSREF · ARXIV
        </span>
        <h1 className="font-headline text-[30px] font-semibold text-dark-on-surface">
          Reference Research
        </h1>
        <p className="font-body text-[13px] text-dark-on-surface-variant">
          Query real peer-reviewed papers and preprints simultaneously across open scientific repositories.
        </p>
      </div>

      <form
        onSubmit={handleSearch}
        className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-4 sm:flex-row sm:items-center"
      >
        <div className="flex flex-1 items-center gap-3">
          <Search className="h-5 w-5 shrink-0 text-dark-primary" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search DOI, author, mechanism, phenomenon, or topic..."
            className="w-full border-0 bg-transparent p-0 font-body text-[14px] text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:outline-none focus:ring-0"
          />
        </div>
        <button
          type="submit"
          disabled={loading || query.trim().length < 2}
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-dark-primary px-4 py-2 font-label text-[12px] font-semibold text-dark-on-primary hover:bg-dark-secondary hover:text-dark-on-secondary disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          <span>{loading ? 'Searching…' : 'Search Literature'}</span>
        </button>
      </form>

      {statuses.length > 0 && (
        <div className="flex flex-wrap items-center gap-4 text-[12px]">
          {statuses.map((s) => (
            <span key={s.provider} className="font-mono text-dark-on-surface-variant">
              {s.label}:{' '}
              <span
                className={
                  s.status === 'complete'
                    ? 'text-success'
                    : s.status === 'failed'
                    ? 'text-rose-400'
                    : 'text-warning'
                }
              >
                {s.status} ({s.recordCount})
              </span>
            </span>
          ))}
        </div>
      )}

      {hasSearched && (
        <div className="flex flex-wrap items-center gap-1.5">
          {SOURCES.map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setSourceFilter(src)}
              className={`rounded-lg border px-3 py-1.5 font-label text-[12px] font-medium transition-colors ${
                sourceFilter === src
                  ? 'border-dark-primary bg-dark-primary-container/25 text-dark-primary'
                  : 'border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface'
              }`}
            >
              {src}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/20 p-4 font-body text-[13px] text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!hasSearched && !loading && (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-10 text-center">
          <p className="max-w-md font-body text-[14px] text-dark-on-surface-variant">
            Enter a scientific topic above to fetch live publications, abstracts, citation counts, and verified DOIs.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {[
              'extremophile hydrothermal vent',
              'cuprate high temperature superconductivity',
              'CRISPR prime editing',
              'K2-18b transmission spectrum',
            ].map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => void handleSearch(undefined, term)}
                className="rounded-lg border border-dark-outline-variant bg-dark-surface-container px-3 py-1.5 font-label text-[12px] text-dark-on-surface-variant hover:border-dark-primary hover:text-dark-on-surface"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading && (
        <div className="flex h-48 items-center justify-center gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low">
          <Loader2 className="h-6 w-6 animate-spin text-dark-primary" />
          <span className="font-body text-[13px] text-dark-on-surface-variant">
            Searching OpenAlex, PubMed, Europe PMC, Crossref, and arXiv…
          </span>
        </div>
      )}

      {!loading && hasSearched && filtered.length === 0 && !error && (
        <div className="rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-10 text-center font-body text-[14px] text-dark-on-surface-variant">
          No papers matched the current query and repository filter.
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div className="flex flex-col gap-4">
          {filtered.map((paper) => {
            const isSaved = savedPaperIds.has(paper.id);
            const apaKey = `${paper.id}-apa`;
            const bibKey = `${paper.id}-bib`;
            return (
              <article
                key={paper.id}
                className="flex flex-col gap-2.5 rounded-xl border border-paper-rule bg-paper-surface p-5 text-paper-ink shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-sky-800">
                    {paper.source} · {paper.year ?? 'n.d.'}
                    {paper.doi ? ` · DOI ${paper.doi}` : ''}
                    {typeof paper.citationCount === 'number'
                      ? ` · ${paper.citationCount.toLocaleString()} citations`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleSavePaper(paper)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-label text-[11px] transition-colors ${
                      isSaved
                        ? 'border-sky-600 bg-sky-50 text-sky-800'
                        : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-sky-600 hover:text-sky-800'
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

                <h2 className="font-headline text-[19px] font-semibold leading-snug text-paper-ink">
                  {paper.title}
                </h2>
                <p className="font-body text-[12px] text-paper-muted">
                  {paper.authors.join(', ')} — <em>{paper.journal}</em>
                </p>
                {paper.abstract && (
                  <p className="font-body text-[13px] leading-relaxed text-slate-700">
                    {paper.abstract}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-4 border-t border-paper-rule pt-3">
                  <button
                    type="button"
                    onClick={() => copyText(apaKey, formatPaperApa(paper))}
                    className="inline-flex items-center gap-1 font-label text-[12px] text-slate-600 hover:text-sky-800"
                  >
                    {copiedKey === apaKey ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                        <span className="text-emerald-700">Copied APA</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy APA</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(bibKey, formatPaperBibtex(paper))}
                    className="inline-flex items-center gap-1 font-label text-[12px] text-slate-600 hover:text-sky-800"
                  >
                    {copiedKey === bibKey ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                        <span className="text-emerald-700">Copied BibTeX</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy BibTeX</span>
                      </>
                    )}
                  </button>
                  <a
                    href={paper.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-label text-[12px] font-medium text-sky-700 hover:underline"
                  >
                    <span>Open source</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

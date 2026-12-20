import { type FormEvent } from 'react';
import {
  ArrowRight,
  Atom,
  Bookmark,
  BookOpen,
  Compass,
  Dna,
  FlaskConical,
  Globe2,
  History,
  Microscope,
  Mountain,
  Orbit,
  Search,
  Sigma,
  Thermometer,
  X,
} from 'lucide-react';
import { ASSETS } from '../data/scienceData';
import type {
  ResearchResponse,
  WorkspaceId,
} from '../types/scivision';
import { ImageWithFallback } from './ImageWithFallback';

interface HomeViewProps {
  query: string;
  onQueryChange: (val: string) => void;
  onRunResearch: (query: string) => void;
  onNavigate: (id: WorkspaceId) => void;
  history: ResearchResponse[];
  savedResultIds: string[];
  onOpenHistoryItem: (item: ResearchResponse) => void;
}

const DISCIPLINES = [
  {
    name: 'Biology & Biotechnology',
    prompt: 'How do extremophilic organisms survive in high-pressure hydrothermal vents?',
    icon: Microscope,
    accent: 'text-success',
  },
  {
    name: 'Genetics & Molecular Science',
    prompt: 'Recent developments in CRISPR prime editing specificity and clinical trials',
    icon: Dna,
    accent: 'text-dark-primary',
  },
  {
    name: 'Physics & Engineering',
    prompt: 'Explain the physics behind high-temperature superconductivity in cuprates',
    icon: Atom,
    accent: 'text-dark-tertiary',
  },
  {
    name: 'Chemistry',
    prompt: 'Solid-state electrolyte mechanisms in lithium-metal battery interfaces',
    icon: FlaskConical,
    accent: 'text-dark-secondary',
  },
  {
    name: 'Astronomy & Space Science',
    prompt: 'Compare atmospheric compositions of temperate sub-Neptune exoplanets',
    icon: Globe2,
    accent: 'text-dark-primary',
  },
  {
    name: 'Climate & Environmental',
    prompt: 'Relationship between ocean warming below 700m and marine biodiversity loss',
    icon: Thermometer,
    accent: 'text-success',
  },
  {
    name: 'Earth Science & Geology',
    prompt: 'How seismic tomography maps mantle plume dynamics under volcanic hotspots',
    icon: Mountain,
    accent: 'text-dark-secondary',
  },
  {
    name: 'Mathematics & Statistics',
    prompt: 'Applications of Bayesian spectral estimation in noisy geophysical time series',
    icon: Sigma,
    accent: 'text-dark-tertiary',
  },
];

const SUGGESTED_EXPLORATIONS = [
  'How do living organisms survive in extreme environments?',
  'Explain the physics behind superconductivity.',
  'Compare the atmospheric compositions of different exoplanets.',
  'Research recent developments in gene editing.',
];

export function HomeView({
  query,
  onQueryChange,
  onRunResearch,
  onNavigate,
  history,
  savedResultIds,
  onOpenHistoryItem,
}: HomeViewProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    onRunResearch(query.trim());
  };

  const savedItems = history.filter((h) => savedResultIds.includes(h.id));

  return (
    <div className="flex flex-col gap-12 pb-12">
      {/* 1. Prominent Central Universal Research Hero */}
      <section
        aria-labelledby="home-hero-title"
        className="synthia-stage-bg synthia-grid-overlay relative overflow-hidden rounded-2xl border border-dark-outline-variant p-6 sm:p-10"
      >
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-8">
            <div className="flex flex-col gap-3">
              <span className="font-mono text-[12px] tracking-wide text-dark-primary">
                SciVision · Evidence-Backed Multi-Discipline Research Console
              </span>
              <h1
                id="home-hero-title"
                className="font-display text-[36px] font-semibold leading-[1.12] tracking-[-0.02em] text-dark-on-surface text-balance sm:text-[48px]"
              >
                Explore any scientific question with live evidence.
              </h1>
              <p className="max-w-[60ch] font-body text-[15px] leading-relaxed text-dark-on-surface-variant sm:text-[16px]">
                SciVision routes your inquiry to appropriate open scientific
                repositories—including OpenAlex, PubMed, Europe PMC, Crossref,
                arXiv, PubChem, UniProt, NASA Exoplanet Archive, and Open-Meteo
                ERA5—and pairs retrieved records with validated visualisations
                and citations.
              </p>
            </div>

            {/* Central Universal Research Search Bar */}
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-lowest p-4 transition-colors focus-within:border-dark-primary"
            >
              <label htmlFor="home-universal-query" className="sr-only">
                Enter any scientific research question
              </label>
              <div className="flex items-start gap-3">
                <Search
                  className="mt-1 h-5 w-5 shrink-0 text-dark-primary"
                  aria-hidden="true"
                />
                <textarea
                  id="home-universal-query"
                  rows={2}
                  value={query}
                  onChange={(e) => onQueryChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSubmit(e);
                    }
                  }}
                  placeholder="Enter any scientific question, hypothesis, or interdisciplinary topic..."
                  className="w-full resize-none border-0 bg-transparent p-0 font-body text-[15px] leading-relaxed text-dark-on-surface placeholder:text-dark-on-surface-variant/70 focus:outline-none focus:ring-0"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => onQueryChange('')}
                    aria-label="Clear query"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dark-outline-variant pt-3">
                <span className="font-mono text-[11px] text-dark-on-surface-variant">
                  OpenAlex · PubMed · Europe PMC · Crossref · arXiv · PubChem · UniProt · NASA · ERA5
                </span>
                <button
                  type="submit"
                  disabled={!query.trim()}
                  className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-dark-primary px-5 py-2.5 font-label text-[13px] font-semibold text-dark-on-primary transition-colors hover:bg-dark-secondary hover:text-dark-on-secondary disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
                >
                  <span>Start Research</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </form>

            {/* Suggested Scientific Explorations */}
            <div className="flex flex-col gap-2">
              <span className="font-label text-[12px] text-dark-on-surface-variant">
                Example explorations (or enter any topic above):
              </span>
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_EXPLORATIONS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => onQueryChange(sample)}
                    className="rounded-lg border border-dark-outline-variant bg-dark-surface-container/80 px-3 py-1.5 text-left font-label text-[12px] text-dark-on-surface-variant transition-colors hover:border-dark-primary hover:text-dark-on-surface"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="hidden lg:col-span-4 lg:block">
            <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-dark-outline-variant bg-dark-surface-container-lowest">
              <ImageWithFallback
                src={ASSETS.nexus}
                alt="SciVision multi-scale scientific discovery nexus"
                className="h-full w-full object-cover"
                fallbackIcon={Orbit}
                fallbackLabel="Multi-Scale Research"
              />
              <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-lg border border-dark-outline-variant bg-dark-surface-container-lowest/90 px-3 py-2 backdrop-blur-sm">
                <span className="font-mono text-[11px] tabular-nums text-dark-primary">
                  Scale: 10⁻¹⁵ m → 10²² m
                </span>
                <span className="font-mono text-[11px] text-dark-secondary">
                  Live APIs
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Research Category Discovery Across Disciplines */}
      <section aria-labelledby="discipline-discovery-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-dark-primary" aria-hidden="true" />
            <h2
              id="discipline-discovery-heading"
              className="font-headline text-[24px] font-semibold text-dark-on-surface"
            >
              Research Categories
            </h2>
          </div>
          <span className="font-body text-[13px] text-dark-on-surface-variant">
            Select a discipline to seed an inquiry, or enter any interdisciplinary topic
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {DISCIPLINES.map(({ name, prompt, icon: Icon, accent }) => (
            <button
              key={name}
              type="button"
              onClick={() => onRunResearch(prompt)}
              className="group flex flex-col justify-between gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container p-5 text-left transition-colors hover:border-dark-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
            >
              <div className="flex flex-col gap-2">
                <Icon className={`h-5 w-5 ${accent}`} aria-hidden="true" />
                <span className="font-title text-[15px] font-medium text-dark-on-surface group-hover:text-dark-primary">
                  {name}
                </span>
                <p className="font-body text-[12px] leading-relaxed text-dark-on-surface-variant">
                  {prompt}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 font-label text-[11px] font-medium text-dark-primary">
                <span>Investigate</span>
                <ArrowRight className="h-3 w-3" />
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Dedicated Data Workspaces */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('climate')}
          className="flex items-center justify-between gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 text-left transition-colors hover:border-dark-primary"
        >
          <div className="flex items-center gap-3.5">
            <Thermometer className="h-6 w-6 shrink-0 text-success" />
            <div>
              <div className="font-title text-[15px] font-medium text-dark-on-surface">
                Climate Research
              </div>
              <div className="font-body text-[12px] text-dark-on-surface-variant">
                3D Earth · Live Model · Radar · INSAT · ERA5
              </div>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-dark-primary" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('space')}
          className="flex items-center justify-between gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 text-left transition-colors hover:border-dark-primary"
        >
          <div className="flex items-center gap-3.5">
            <Globe2 className="h-6 w-6 shrink-0 text-dark-primary" />
            <div>
              <div className="font-title text-[15px] font-medium text-dark-on-surface">
                Space Research
              </div>
              <div className="font-body text-[12px] text-dark-on-surface-variant">
                Live NASA Exoplanet Archive TAP
              </div>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-dark-primary" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reference')}
          className="flex items-center justify-between gap-4 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5 text-left transition-colors hover:border-dark-primary"
        >
          <div className="flex items-center gap-3.5">
            <BookOpen className="h-6 w-6 shrink-0 text-dark-secondary" />
            <div>
              <div className="font-title text-[15px] font-medium text-dark-on-surface">
                Reference Research
              </div>
              <div className="font-body text-[12px] text-dark-on-surface-variant">
                OpenAlex, PubMed, Europe PMC, Crossref & arXiv
              </div>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-dark-primary" />
        </button>
      </section>

      {/* 4. Recent Research & Saved Research */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-dark-primary" />
              <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
                Recent Research
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="font-label text-[12px] text-dark-primary hover:underline"
            >
              View all
            </button>
          </div>
          {history.length === 0 ? (
            <p className="py-6 text-center font-body text-[13px] text-dark-on-surface-variant">
              Your live research sessions will appear here after you run a query.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-dark-outline-variant">
              {history.slice(0, 4).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenHistoryItem(item)}
                  className="flex flex-col gap-1 py-3 text-left transition-colors first:pt-1 last:pb-1 hover:text-dark-primary"
                >
                  <span className="truncate font-body text-[14px] font-medium text-dark-on-surface">
                    {item.query}
                  </span>
                  <span className="font-mono text-[11px] text-dark-on-surface-variant">
                    {item.primaryDiscipline} · {item.papers.length} papers ·{' '}
                    {item.status ?? item.overallStatus}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container-low p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-dark-secondary" />
              <h2 className="font-title text-[16px] font-semibold text-dark-on-surface">
                Saved Research
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('saved')}
              className="font-label text-[12px] text-dark-primary hover:underline"
            >
              Manage saved
            </button>
          </div>
          {savedItems.length === 0 ? (
            <p className="py-6 text-center font-body text-[13px] text-dark-on-surface-variant">
              Bookmark research results, references, datasets, or charts to pin them here.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-dark-outline-variant">
              {savedItems.slice(0, 4).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenHistoryItem(item)}
                  className="flex flex-col gap-1 py-3 text-left transition-colors first:pt-1 last:pb-1 hover:text-dark-primary"
                >
                  <span className="truncate font-body text-[14px] font-medium text-dark-on-surface">
                    {item.query}
                  </span>
                  <span className="font-mono text-[11px] text-dark-on-surface-variant">
                    {item.primaryDiscipline} · {item.charts.length} charts · Saved
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

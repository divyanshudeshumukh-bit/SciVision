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
    <div className="flex flex-col gap-12 pb-14">
      {/* 1. Architectural Scientific Intelligence Entry Hero */}
      <section
        aria-labelledby="home-hero-title"
        className="synthia-stage-bg synthia-grid-overlay relative overflow-hidden border-b border-dark-outline-variant px-1 pt-4 pb-10 sm:px-4 sm:pt-8 sm:pb-12"
      >
        <div className="grid grid-cols-1 items-end gap-10 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-8">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 font-mono text-[10.5px] tracking-[0.14em] uppercase text-dark-primary">
                <span>SciVision Observatory</span>
                <span className="h-px w-8 bg-dark-primary/40" aria-hidden="true" />
                <span className="text-dark-on-surface-variant">Multi-Discipline Evidence Console</span>
              </div>
              <h1
                id="home-hero-title"
                className="font-display text-[36px] font-semibold leading-[1.08] tracking-[-0.025em] text-dark-on-surface text-balance sm:text-[50px]"
              >
                Explore any scientific question with live evidence.
              </h1>
              <p className="max-w-[58ch] font-body text-[14.5px] leading-relaxed text-dark-on-surface-variant sm:text-[15.5px]">
                Investigate questions across biology, physics, chemistry, astronomy,
                climate, geology, engineering, and mathematics. SciVision routes each
                inquiry to live open repositories and renders validated visualisations
                with verifiable citations.
              </p>
            </div>

            {/* Central Universal Research Entry */}
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 rounded-lg border border-dark-outline bg-dark-surface-container-lowest/95 p-4 transition-colors focus-within:border-dark-primary"
            >
              <label htmlFor="home-universal-query" className="sr-only">
                Enter any scientific research question
              </label>
              <div className="flex items-start gap-3">
                <Search
                  className="mt-1 h-4 w-4 shrink-0 text-dark-primary"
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
                  placeholder="Enter a research question, hypothesis, compound, species, or phenomenon..."
                  className="w-full resize-none border-0 bg-transparent p-0 font-body text-[14.5px] leading-relaxed text-dark-on-surface placeholder:text-dark-on-surface-variant/65 focus:outline-none focus:ring-0"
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

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dark-outline-variant/80 pt-3">
                <span className="font-mono text-[10px] tracking-wide text-dark-on-surface-variant/85">
                  OpenAlex · PubMed · Europe PMC · Crossref · arXiv · PubChem · UniProt · NASA · ERA5
                </span>
                <button
                  type="submit"
                  disabled={!query.trim()}
                  className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md bg-dark-primary px-4 py-2 font-label text-[12.5px] font-semibold text-dark-on-primary transition-colors hover:bg-dark-secondary hover:text-dark-on-secondary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Start Research</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </form>

            {/* Restrained Inline Example Links */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px]">
              <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant/75">
                Examples:
              </span>
              {SUGGESTED_EXPLORATIONS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onQueryChange(sample)}
                  className="border-b border-dark-outline-variant pb-0.5 text-left font-body text-[12px] text-dark-on-surface-variant transition-colors hover:border-dark-primary hover:text-dark-on-surface"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>

          <div className="hidden lg:col-span-4 lg:block">
            <div className="relative aspect-[4/4] w-full overflow-hidden rounded-lg border border-dark-outline-variant bg-dark-surface-container-lowest">
              <ImageWithFallback
                src={ASSETS.nexus}
                alt="SciVision multi-scale scientific discovery nexus"
                className="h-full w-full object-cover"
                fallbackIcon={Orbit}
                fallbackLabel="Multi-Scale Research"
              />
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-dark-outline-variant/80 bg-[#04070D]/90 px-3.5 py-2.5">
                <span className="font-mono text-[10.5px] tabular-nums text-dark-primary">
                  10⁻¹⁵ m → 10²² m
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-dark-on-surface-variant">
                  Live Repositories
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Dedicated Observatory Workspaces Strip */}
      <section aria-label="Dedicated data workspaces" className="grid grid-cols-1 divide-y divide-dark-outline-variant border-y border-dark-outline-variant md:grid-cols-3 md:divide-x md:divide-y-0">
        <button
          type="button"
          onClick={() => onNavigate('climate')}
          className="group flex items-start justify-between gap-4 px-2 py-5 text-left transition-colors hover:bg-dark-surface-container-low/60 md:px-6"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-success">
              <Thermometer className="h-3.5 w-3.5" />
              <span>Earth Observation</span>
            </div>
            <div className="font-headline text-[20px] font-semibold text-dark-on-surface group-hover:text-dark-primary">
              Climate Research
            </div>
            <div className="font-body text-[12px] text-dark-on-surface-variant">
              3D globe, NWP estimates, radar reflectivity, INSAT imagery & ERA5 archive.
            </div>
          </div>
          <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-dark-outline group-hover:text-dark-primary" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('space')}
          className="group flex items-start justify-between gap-4 px-2 py-5 text-left transition-colors hover:bg-dark-surface-container-low/60 md:px-6"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-dark-primary">
              <Globe2 className="h-3.5 w-3.5" />
              <span>Astrophysics TAP</span>
            </div>
            <div className="font-headline text-[20px] font-semibold text-dark-on-surface group-hover:text-dark-primary">
              Space Research
            </div>
            <div className="font-body text-[12px] text-dark-on-surface-variant">
              Live NASA Exoplanet Archive parameters, scatter plots & orbital schematics.
            </div>
          </div>
          <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-dark-outline group-hover:text-dark-primary" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reference')}
          className="group flex items-start justify-between gap-4 px-2 py-5 text-left transition-colors hover:bg-dark-surface-container-low/60 md:px-6"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-dark-secondary">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Scholarly Index</span>
            </div>
            <div className="font-headline text-[20px] font-semibold text-dark-on-surface group-hover:text-dark-primary">
              Reference Research
            </div>
            <div className="font-body text-[12px] text-dark-on-surface-variant">
              Simultaneous search across OpenAlex, PubMed, Europe PMC, Crossref & arXiv.
            </div>
          </div>
          <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-dark-outline group-hover:text-dark-primary" />
        </button>
      </section>

      {/* 3. Discipline Index (Architectural Hairline Ledger instead of 8 identical card boxes) */}
      <section aria-labelledby="discipline-discovery-heading" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-dark-primary">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Discipline Index</span>
            </div>
            <h2
              id="discipline-discovery-heading"
              className="font-headline text-[26px] font-semibold text-dark-on-surface"
            >
              Research Categories
            </h2>
          </div>
          <span className="font-body text-[12.5px] text-dark-on-surface-variant">
            Select a domain inquiry to launch, or enter any interdisciplinary topic above
          </span>
        </div>

        <div className="grid grid-cols-1 border-t border-dark-outline-variant md:grid-cols-2">
          {DISCIPLINES.map(({ name, prompt, icon: Icon, accent }, idx) => (
            <button
              key={name}
              type="button"
              onClick={() => onRunResearch(prompt)}
              className={`group flex items-start justify-between gap-4 border-b border-dark-outline-variant px-2 py-4 text-left transition-colors hover:bg-dark-surface-container-low/70 sm:px-4 ${
                idx % 2 === 0 ? 'md:border-r' : ''
              }`}
            >
              <div className="flex min-w-0 items-start gap-3.5">
                <div className="mt-0.5 flex flex-col items-center gap-1">
                  <Icon className={`h-4 w-4 shrink-0 ${accent}`} aria-hidden="true" />
                  <span className="font-mono text-[9px] tabular-nums text-dark-on-surface-variant/50">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-title text-[14px] font-semibold text-dark-on-surface group-hover:text-dark-primary">
                    {name}
                  </span>
                  <p className="font-body text-[12px] leading-relaxed text-dark-on-surface-variant">
                    {prompt}
                  </p>
                </div>
              </div>
              <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-dark-outline transition-transform group-hover:translate-x-0.5 group-hover:text-dark-primary" />
            </button>
          ))}
        </div>
      </section>

      {/* 4. Recent Research & Saved Research */}
      <div className="grid grid-cols-1 gap-10 border-t border-dark-outline-variant pt-8 lg:grid-cols-2">
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 border-b border-dark-outline-variant pb-2.5">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-dark-primary" />
              <h2 className="font-title text-[14px] font-semibold text-dark-on-surface">
                Recent Research
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="font-mono text-[10.5px] text-dark-primary hover:underline"
            >
              View all →
            </button>
          </div>
          {history.length === 0 ? (
            <p className="py-5 font-body text-[12.5px] text-dark-on-surface-variant">
              Your live research sessions will appear here after you run a query.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-dark-outline-variant/70">
              {history.slice(0, 4).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenHistoryItem(item)}
                  className="flex flex-col gap-0.5 py-3 text-left transition-colors hover:text-dark-primary"
                >
                  <span className="truncate font-body text-[13.5px] font-medium text-dark-on-surface">
                    {item.query}
                  </span>
                  <span className="font-mono text-[10.5px] text-dark-on-surface-variant">
                    {item.primaryDiscipline} · {item.papers.length} papers ·{' '}
                    {item.status ?? item.overallStatus}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 border-b border-dark-outline-variant pb-2.5">
            <div className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-dark-secondary" />
              <h2 className="font-title text-[14px] font-semibold text-dark-on-surface">
                Saved Research
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('saved')}
              className="font-mono text-[10.5px] text-dark-primary hover:underline"
            >
              Manage saved →
            </button>
          </div>
          {savedItems.length === 0 ? (
            <p className="py-5 font-body text-[12.5px] text-dark-on-surface-variant">
              Bookmark research results, references, datasets, or charts to pin them here.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-dark-outline-variant/70">
              {savedItems.slice(0, 4).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenHistoryItem(item)}
                  className="flex flex-col gap-0.5 py-3 text-left transition-colors hover:text-dark-primary"
                >
                  <span className="truncate font-body text-[13.5px] font-medium text-dark-on-surface">
                    {item.query}
                  </span>
                  <span className="font-mono text-[10.5px] text-dark-on-surface-variant">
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

import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { getCacheStats } from './server/cache.ts';
import {
  buildFallbackSynthesisNotice,
  classifyIntentWithGemini,
  isGeminiConfigured,
  synthesizeWithGemini,
} from './server/gemini.ts';
import {
  fetchArxiv,
  fetchCrossref,
  fetchEuropePmc,
  fetchNasaExoplanets,
  fetchOpenAlex,
  fetchOpenMeteoClimate,
  fetchPubChemCompound,
  fetchPubMed,
  fetchUniProtProteins,
  routeDisciplineHeuristic,
} from './server/providers.ts';
import {
  fetchAllowlistedSatelliteImage,
  fetchOpenMeteoCurrentAndHourly,
  fetchOpenMeteoGlobalGrid,
  fetchRainViewerMetadata,
  fetchSatelliteStatus,
  searchOpenMeteoLocations,
} from './server/climateLive.ts';
import type {
  DynamicChartSpec,
  EvidenceItem,
  MismatchCorrection,
  NumericEvidence,
  ProviderStatus,
  ResearchResponse,
  ResearchTableSpec,
  ScientificPaper,
} from './server/types.ts';
import {
  auditAndCorrectRouting,
  buildValidationReport,
  computeUnifiedResearchStatus,
  convertTemperatureUnit,
  deduplicatePapers,
  detectMissingInput,
  resolveLocationFromQuery,
  validateAndFilterCharts,
} from './server/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));

// Health, cache metrics, and real provider capability check (never exposes secret values)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'SciVision API',
    runtime: `Node ${process.version}`,
    geminiConfigured: isGeminiConfigured(),
    cache: getCacheStats(),
    providers: [
      { id: 'openalex', name: 'OpenAlex Scholarly Works', live: true },
      { id: 'pubmed', name: 'PubMed / NCBI E-utilities', live: true },
      { id: 'europe_pmc', name: 'Europe PMC', live: true },
      { id: 'crossref', name: 'Crossref DOI Registry', live: true },
      { id: 'arxiv', name: 'arXiv Preprints', live: true },
      { id: 'pubchem', name: 'PubChem PUG REST', live: true },
      { id: 'uniprot', name: 'UniProtKB Proteins', live: true },
      { id: 'nasa_exoplanets', name: 'NASA Exoplanet Archive TAP', live: true },
      { id: 'open_meteo', name: 'Open-Meteo ERA5 & Forecast Model', live: true },
      { id: 'rainviewer', name: 'RainViewer Weather Radar (best-effort)', live: true },
      { id: 'imd_insat', name: 'IMD INSAT-3D / 3DR Quick-Look Satellite', live: true },
      { id: 'mosdac', name: 'ISRO MOSDAC Raw Archive (auth required)', live: false },
      {
        id: 'gemini_synthesis',
        name: 'Gemini Evidence Synthesis (gemini-helium)',
        live: isGeminiConfigured(),
      },
    ],
  });
});

const ResearchBodySchema = z.object({
  query: z.string().trim().min(3).max(600),
  providers: z
    .object({
      openalex: z.boolean().optional(),
      pubmed: z.boolean().optional(),
      europe_pmc: z.boolean().optional(),
      crossref: z.boolean().optional(),
      arxiv: z.boolean().optional(),
      pubchem: z.boolean().optional(),
      uniprot: z.boolean().optional(),
      nasa_exoplanets: z.boolean().optional(),
      open_meteo: z.boolean().optional(),
    })
    .optional(),
});

app.post('/api/research', async (req: Request, res: Response) => {
  const parsed = ResearchBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Please enter a scientific question between 3 and 600 characters.',
      details: parsed.error.flatten(),
    });
    return;
  }

  const query = parsed.data.query.trim();
  const userProviders = parsed.data.providers;
  const corrections: MismatchCorrection[] = [];

  // Phase 4: Check for missing required parameters (e.g., local climate query without location)
  const clarification = detectMissingInput(query);
  if (clarification) {
    const responsePayload: ResearchResponse = {
      id: `res-${Date.now()}`,
      query,
      createdAt: new Date().toISOString(),
      status: 'NEEDS_INPUT',
      overallStatus: 'partial',
      primaryDiscipline: 'Climate & Environmental Science',
      secondaryDisciplines: [],
      routingRationale:
        'Clarification required before querying historical ERA5 climate reanalysis data.',
      searchTermsUsed: [query],
      overview: clarification.reason,
      mainFindings: [],
      scientificExplanations: [],
      numericalEvidence: [],
      evidenceItems: [],
      validationReport: buildValidationReport({
        duplicatesRemoved: 0,
        missingValuesDetected: 1,
        invalidChartsRejected: 0,
        corrections: [
          {
            id: 'missing-location',
            category: 'data_quality',
            severity: 'info',
            detected: 'Location-specific climate query did not include a city, region, or coordinates.',
            actionTaken: 'Requested location clarification instead of silently substituting an unrelated station.',
          },
        ],
      }),
      clarification,
      charts: [],
      tables: [],
      papers: [],
      methodology: 'Input completeness check before provider dispatch.',
      limitations: ['A geographic location is required to retrieve station-level climate observations.'],
      relatedQuestions: clarification.options.map((o) => o.refinedQuery),
      providerStatuses: [],
      imageKey: 'earthRadiation',
    };
    res.json(responsePayload);
    return;
  }

  // Step 1: Query understanding & discipline routing
  const heuristic = routeDisciplineHeuristic(query);
  const { classification } = await classifyIntentWithGemini(query);

  const primaryDiscipline = classification?.primaryDiscipline || heuristic.primaryDiscipline;
  const secondaryDisciplines =
    classification?.secondaryDisciplines ?? heuristic.secondaryDisciplines;
  const routingRationale = classification?.routingRationale || heuristic.routingRationale;
  const searchQuery = (classification?.searchQuery || heuristic.searchTerms[0] || query).trim();

  // Step 2: Intelligent routing mismatch detection & self-correction
  const initialRouting = {
    openalex: userProviders?.openalex ?? true,
    pubmed: userProviders?.pubmed ?? (classification?.usePubMed ?? heuristic.usePubMed),
    europePmc: userProviders?.europe_pmc ?? heuristic.useEuropePmc,
    crossref: userProviders?.crossref ?? heuristic.useCrossref,
    arxiv: userProviders?.arxiv ?? (classification?.useArxiv ?? heuristic.useArxiv),
    nasaExoplanets:
      userProviders?.nasa_exoplanets ??
      (classification?.useNasaExoplanets ?? heuristic.useNasaExoplanets),
    openMeteo:
      userProviders?.open_meteo ?? (classification?.useOpenMeteo ?? heuristic.useOpenMeteo),
    pubchem: userProviders?.pubchem ?? heuristic.usePubChem,
    uniprot: userProviders?.uniprot ?? heuristic.useUniProt,
  };

  const audited = auditAndCorrectRouting({
    query,
    primaryDiscipline,
    requested: initialRouting,
  });
  corrections.push(...audited.corrections);
  const active = audited.corrected;

  const statuses: ProviderStatus[] = [];
  const rawPapers: ScientificPaper[] = [];
  let openAlexTotal = 0;
  let pubMedTotal = 0;

  let exoplanetData: Awaited<ReturnType<typeof fetchNasaExoplanets>> | null = null;
  let meteoData: Awaited<ReturnType<typeof fetchOpenMeteoClimate>> | null = null;
  let pubchemData: Awaited<ReturnType<typeof fetchPubChemCompound>> | null = null;
  let uniprotData: Awaited<ReturnType<typeof fetchUniProtProteins>> | null = null;
  const matchedLoc = resolveLocationFromQuery(query);
  const resolvedLoc = matchedLoc ?? {
    label: 'Mauna Loa, Hawaii (Reference Baseline)',
    lat: 19.5362,
    lon: -155.5763,
  };
  const usedBaselineStationFallback = !matchedLoc && active.openMeteo;

  const tasks: Promise<void>[] = [];

  if (active.openalex) {
    tasks.push(
      fetchOpenAlex(searchQuery, 10).then((r) => {
        statuses.push(r.status);
        rawPapers.push(...r.papers);
        openAlexTotal = r.totalCount;
      })
    );
  }
  if (active.pubmed) {
    tasks.push(
      fetchPubMed(searchQuery, 8).then((r) => {
        statuses.push(r.status);
        rawPapers.push(...r.papers);
        pubMedTotal = r.totalCount;
      })
    );
  }
  if (active.europePmc) {
    tasks.push(
      fetchEuropePmc(searchQuery, 6).then((r) => {
        statuses.push(r.status);
        rawPapers.push(...r.papers);
      })
    );
  }
  if (active.crossref) {
    tasks.push(
      fetchCrossref(searchQuery, 6).then((r) => {
        statuses.push(r.status);
        rawPapers.push(...r.papers);
      })
    );
  }
  if (active.arxiv) {
    tasks.push(
      fetchArxiv(searchQuery, 8).then((r) => {
        statuses.push(r.status);
        rawPapers.push(...r.papers);
      })
    );
  }
  if (active.pubchem) {
    tasks.push(
      fetchPubChemCompound(searchQuery).then((r) => {
        statuses.push(r.status);
        pubchemData = r;
      })
    );
  }
  if (active.uniprot) {
    tasks.push(
      fetchUniProtProteins(searchQuery, 6).then((r) => {
        statuses.push(r.status);
        uniprotData = r;
      })
    );
  }
  if (active.nasaExoplanets) {
    tasks.push(
      fetchNasaExoplanets({ limit: 60 }).then((r) => {
        statuses.push(r.status);
        exoplanetData = r;
      })
    );
  }
  if (active.openMeteo) {
    tasks.push(
      fetchOpenMeteoClimate({
        latitude: resolvedLoc.lat,
        longitude: resolvedLoc.lon,
        startYear: 1995,
        endYear: new Date().getFullYear() - 1,
        granularity: 'annual',
      }).then((r) => {
        statuses.push(r.status);
        meteoData = r;
      })
    );
  }

  await Promise.allSettled(tasks);

  // Step 3: Deduplicate, validate & normalize retrieved evidence
  const { unique: dedupedPapers, duplicatesRemoved, missingAbstracts, temporalCoverage } =
    deduplicatePapers(rawPapers);

  if (duplicatesRemoved > 0) {
    corrections.push({
      id: 'dedup-papers',
      category: 'data_quality',
      severity: 'corrected',
      detected: `Identified ${duplicatesRemoved} duplicate scholarly record(s) across overlapping repositories.`,
      actionTaken: 'Deduplicated by DOI and normalized title while preserving primary source provenance.',
      originalValue: `${rawPapers.length} raw`,
      correctedValue: `${dedupedPapers.length} unique`,
    });
  }

  const candidateCharts: DynamicChartSpec[] = [];
  const tables: ResearchTableSpec[] = [];
  const numericalEvidence: NumericEvidence[] = [];
  const evidenceItems: EvidenceItem[] = [];

  if (openAlexTotal > 0) {
    numericalEvidence.push({
      label: 'OpenAlex Indexed Matches',
      value: openAlexTotal.toLocaleString(),
      unit: 'works',
      source: 'OpenAlex',
      kind: 'retrieved_dataset',
    });
  }
  if (pubMedTotal > 0) {
    numericalEvidence.push({
      label: 'PubMed Articles',
      value: pubMedTotal.toLocaleString(),
      unit: 'articles',
      source: 'PubMed / NCBI',
      kind: 'retrieved_dataset',
    });
  }

  const withCitations = dedupedPapers.filter((p) => typeof p.citationCount === 'number');
  if (withCitations.length > 0) {
    const maxCit = Math.max(...withCitations.map((p) => p.citationCount ?? 0));
    const avgCit = Math.round(
      withCitations.reduce((sum, p) => sum + (p.citationCount ?? 0), 0) /
        withCitations.length
    );
    numericalEvidence.push({
      label: 'Highest Cited Retrieved Paper',
      value: maxCit.toLocaleString(),
      unit: 'citations',
      source: 'OpenAlex / Europe PMC / Crossref',
      kind: 'calculated_result',
    });
    numericalEvidence.push({
      label: 'Mean Citations (Sample)',
      value: avgCit.toLocaleString(),
      unit: 'citations',
      source: `n=${withCitations.length} works`,
      kind: 'calculated_result',
    });
  }

  // Provenance tagging
  if (dedupedPapers.length > 0) {
    evidenceItems.push({
      id: 'ev-lit',
      kind: 'scholarly_finding',
      label: `${dedupedPapers.length} unique scholarly records`,
      detail: `Retrieved across ${Array.from(new Set(dedupedPapers.map((p) => p.source))).join(', ')}${
        temporalCoverage ? ` (${temporalCoverage})` : ''
      }.`,
      source: 'Open Scholarly Repositories',
    });
  }

  // Literature publication timeline bar chart
  const yearCounts = new Map<
    number,
    { OpenAlex: number; PubMed: number; 'Europe PMC': number; Crossref: number; arXiv: number }
  >();
  for (const p of dedupedPapers) {
    if (!p.year || p.year < 1970 || p.year > 2030) continue;
    const cur = yearCounts.get(p.year) ?? {
      OpenAlex: 0,
      PubMed: 0,
      'Europe PMC': 0,
      Crossref: 0,
      arXiv: 0,
    };
    cur[p.source]++;
    yearCounts.set(p.year, cur);
  }
  if (yearCounts.size >= 2) {
    candidateCharts.push({
      id: 'pub-year-distribution',
      title: 'Publication Timeline of Retrieved Literature',
      description:
        'Publication years of the actual peer-reviewed works and preprints returned for this query.',
      kind: 'bar',
      xKey: 'year',
      xLabel: 'Publication Year',
      yLabel: 'Works',
      yUnit: 'count',
      series: [
        { key: 'OpenAlex', label: 'OpenAlex', color: '#22D3EE' },
        { key: 'PubMed', label: 'PubMed', color: '#10B981' },
        { key: 'Europe PMC', label: 'Europe PMC', color: '#14B8A6' },
        { key: 'Crossref', label: 'Crossref', color: '#F59E0B' },
        { key: 'arXiv', label: 'arXiv', color: '#60A5FA' },
      ],
      source: 'OpenAlex · PubMed · Europe PMC · Crossref · arXiv',
      data: Array.from(yearCounts.entries())
        .sort(([a], [b]) => a - b)
        .map(([year, c]) => ({ year: String(year), ...c })),
    });
  }

  // PubChem compounds table
  if (pubchemData && (pubchemData as { compounds: unknown[] }).compounds.length > 0) {
    const compounds = (pubchemData as Awaited<ReturnType<typeof fetchPubChemCompound>>).compounds;
    tables.push({
      id: 'pubchem-compounds',
      title: 'Chemical Compound Properties (PubChem)',
      source: 'NCBI PubChem PUG REST',
      columns: [
        { key: 'cid', label: 'CID' },
        { key: 'name', label: 'Query Term' },
        { key: 'molecularFormula', label: 'Formula' },
        { key: 'molecularWeight', label: 'Mol. Weight (g/mol)' },
        { key: 'xlogp', label: 'XLogP' },
        { key: 'iupacName', label: 'IUPAC Name' },
      ],
      rows: compounds.map((c) => ({
        cid: c.cid,
        name: c.name,
        molecularFormula: c.molecularFormula,
        molecularWeight: c.molecularWeight,
        xlogp: c.xlogp ?? null,
        iupacName: c.iupacName,
      })),
    });
    evidenceItems.push({
      id: 'ev-pubchem',
      kind: 'retrieved_dataset',
      label: `${compounds.length} chemical property record(s)`,
      detail: `Molecular formula ${compounds[0].molecularFormula}, weight ${compounds[0].molecularWeight} g/mol.`,
      source: 'PubChem PUG REST',
    });
  }

  // UniProt protein table
  if (uniprotData && (uniprotData as { proteins: unknown[] }).proteins.length > 0) {
    const proteins = (uniprotData as Awaited<ReturnType<typeof fetchUniProtProteins>>).proteins;
    tables.push({
      id: 'uniprot-proteins',
      title: 'Protein Entries (UniProtKB)',
      source: 'UniProt Consortium REST API',
      columns: [
        { key: 'accession', label: 'Accession' },
        { key: 'proteinName', label: 'Protein Name' },
        { key: 'organism', label: 'Organism' },
        { key: 'gene', label: 'Gene' },
        { key: 'lengthAa', label: 'Length (aa)' },
        { key: 'reviewed', label: 'Status' },
      ],
      rows: proteins.map((p) => ({
        accession: p.accession,
        proteinName: p.proteinName,
        organism: p.organism,
        gene: p.geneNames.join(', ') || '—',
        lengthAa: p.lengthAa,
        reviewed: p.reviewed ? 'Swiss-Prot' : 'TrEMBL',
      })),
    });
    evidenceItems.push({
      id: 'ev-uniprot',
      kind: 'retrieved_dataset',
      label: `${proteins.length} protein sequence entries`,
      detail: 'Curated and unreviewed entries returned from UniProtKB.',
      source: 'UniProtKB',
    });
  }

  // NASA Exoplanets scatter + unit normalization example (K -> °C preserved alongside K!)
  if (exoplanetData && (exoplanetData as { exoplanets: unknown[] }).exoplanets.length > 0) {
    const planets = (exoplanetData as Awaited<ReturnType<typeof fetchNasaExoplanets>>).exoplanets;
    let convertedSample = false;
    const enrichedRows = planets.slice(0, 15).map((p) => {
      let eqTempC: number | null = null;
      if (p.equilibriumTempK !== null && p.equilibriumTempK >= 0) {
        const conv = convertTemperatureUnit(p.equilibriumTempK, 'K', 'C');
        eqTempC = conv.value;
        if (!convertedSample) {
          convertedSample = true;
          corrections.push({
            id: 'unit-exo-k-c',
            category: 'unit',
            severity: 'corrected',
            detected: 'NASA Exoplanet Archive reports equilibrium temperature in Kelvin (K).',
            actionTaken:
              'Calculated parallel Celsius column using C = K − 273.15 while preserving original Kelvin measurement.',
            originalValue: `${conv.originalValue} K`,
            correctedValue: `${conv.value} °C`,
          });
        }
      }
      return {
        name: p.name,
        radiusEarth: p.radiusEarth,
        orbitalPeriodDays: p.orbitalPeriodDays,
        equilibriumTempK: p.equilibriumTempK,
        equilibriumTempC: eqTempC,
        discoveryMethod: p.discoveryMethod,
        discoveryYear: p.discoveryYear,
      };
    });

    candidateCharts.unshift({
      id: 'nasa-exoplanet-scatter',
      title: 'Confirmed Exoplanets: Orbital Period vs. Radius',
      description:
        'Live sample of recently catalogued exoplanets from the NASA Exoplanet Archive (Caltech/IPAC TAP).',
      kind: 'scatter',
      xKey: 'orbitalPeriodDays',
      xLabel: 'Orbital Period',
      xUnit: 'days',
      yKey: 'radiusEarth',
      yLabel: 'Planet Radius',
      yUnit: 'R⊕',
      series: [{ key: 'radiusEarth', label: 'Planet Radius (R⊕)', color: '#22D3EE', unit: 'R⊕' }],
      source: 'NASA Exoplanet Archive (pscomppars)',
      data: planets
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
    });

    tables.push({
      id: 'exoplanet-table',
      title: 'Confirmed Exoplanet Catalogue Sample',
      source: 'NASA Exoplanet Archive',
      columns: [
        { key: 'name', label: 'Planet' },
        { key: 'radiusEarth', label: 'Radius (R⊕)' },
        { key: 'orbitalPeriodDays', label: 'Period (days)' },
        { key: 'equilibriumTempK', label: 'Eq. Temp (K)' },
        { key: 'equilibriumTempC', label: 'Eq. Temp (°C)' },
        { key: 'discoveryMethod', label: 'Method' },
        { key: 'discoveryYear', label: 'Year' },
      ],
      rows: enrichedRows,
    });

    evidenceItems.push({
      id: 'ev-nasa',
      kind: 'original_observation',
      label: `${planets.length} confirmed exoplanet records`,
      detail: 'Measured/catalogued parameters from Caltech/IPAC TAP pscomppars table.',
      source: 'NASA Exoplanet Archive',
    });
  }

  // Open-Meteo ERA5 climate trend
  if (meteoData && (meteoData as { points: unknown[] }).points.length > 0) {
    const pts = (meteoData as Awaited<ReturnType<typeof fetchOpenMeteoClimate>>).points;
    const valid = pts.filter((p) => p.tempMeanC !== null);
    if (valid.length >= 5) {
      const latest = valid[valid.length - 1];
      numericalEvidence.push({
        label: `${resolvedLoc.label.split(',')[0]} Mean (${latest.period})`,
        value: `${latest.tempMeanC?.toFixed(2)}`,
        unit: '°C',
        source: 'Open-Meteo ERA5',
        kind: 'retrieved_dataset',
      });
      if (usedBaselineStationFallback) {
        corrections.push({
          id: 'climate-baseline-station-note',
          category: 'data_quality',
          severity: 'info',
          detected:
            'Climate inquiry did not name a specific city or coordinates; global-mean gridded synthesis is not directly served by single-point ERA5 queries.',
          actionTaken:
            'Plotted the NOAA Mauna Loa reference baseline observatory (single-point ERA5 grid) for context rather than mislabelling it as a global average.',
        });
      }
      candidateCharts.unshift({
        id: 'open-meteo-climate-trend',
        title: `${resolvedLoc.label}: Annual Mean Temperature`,
        description: usedBaselineStationFallback
          ? `Single-point ERA5 reference baseline at ${resolvedLoc.lat.toFixed(2)}°, ${resolvedLoc.lon.toFixed(2)}° (not a global spatial average).`
          : `Historical ERA5 reanalysis annual mean temperature at ${resolvedLoc.lat.toFixed(2)}°, ${resolvedLoc.lon.toFixed(2)}°.`,
        kind: 'line',
        xKey: 'period',
        xLabel: 'Year',
        yLabel: 'Mean Temperature',
        yUnit: '°C',
        series: [
          { key: 'tempMeanC', label: 'Mean Temp (°C)', color: '#22D3EE', unit: '°C' },
          { key: 'tempMaxC', label: 'Mean Daily Max (°C)', color: '#F59E0B', unit: '°C' },
        ],
        source: 'Open-Meteo ERA5 Archive',
        data: pts.map((p) => ({
          period: p.period,
          tempMeanC: p.tempMeanC,
          tempMaxC: p.tempMaxC,
        })),
      });
      evidenceItems.push({
        id: 'ev-meteo',
        kind: 'retrieved_dataset',
        label: `${pts.length} annual climate reanalysis bins`,
        detail: usedBaselineStationFallback
          ? `Single-point ERA5 reanalysis series at ${resolvedLoc.label} (illustrative baseline, not global mean).`
          : `ERA5 gridded reanalysis series for ${resolvedLoc.label}.`,
        source: 'Open-Meteo ERA5',
      });
    }
  }

  // Step 4: Validate all visualisations before emitting
  const chartValidation = validateAndFilterCharts(candidateCharts);
  corrections.push(...chartValidation.corrections);

  // Step 5: Gemini synthesis (grounded strictly in retrieved records)
  const numericSummary = numericalEvidence
    .map((n) => `${n.label}: ${n.value}${n.unit ? ` ${n.unit}` : ''} (${n.source})`)
    .join('; ');

  const { synthesis, status: geminiStatus } = await synthesizeWithGemini({
    query,
    primaryDiscipline,
    secondaryDisciplines,
    papers: dedupedPapers,
    numericSummary,
  });
  statuses.push(geminiStatus);

  if (synthesis) {
    evidenceItems.push({
      id: 'ev-gemini',
      kind: 'model_interpretation',
      label: 'Synthesised research narrative',
      detail: 'Generated by gemini-helium grounded strictly in the retrieved evidence above.',
      source: 'Gemini Synthesis',
    });
  }

  const narrative =
    synthesis ?? buildFallbackSynthesisNotice(dedupedPapers, geminiStatus);

  const totalRecords =
    dedupedPapers.length +
    tables.reduce((acc, t) => acc + t.rows.length, 0) +
    chartValidation.validCharts.reduce((acc, c) => acc + c.data.length, 0);

  const unifiedStatus = computeUnifiedResearchStatus({
    hasClarification: false,
    totalRecords,
    providerStatuses: statuses,
  });

  const overallStatus =
    unifiedStatus === 'SUCCESS'
      ? 'complete'
      : unifiedStatus === 'PARTIAL'
      ? 'partial'
      : unifiedStatus === 'PROVIDER_FAILURE'
      ? 'failed'
      : 'unavailable';

  const responsePayload: ResearchResponse = {
    id: `res-${Date.now()}`,
    query,
    createdAt: new Date().toISOString(),
    status: unifiedStatus,
    overallStatus,
    primaryDiscipline,
    secondaryDisciplines,
    routingRationale,
    searchTermsUsed: [searchQuery],
    overview: narrative.overview,
    mainFindings: narrative.mainFindings,
    scientificExplanations: narrative.scientificExplanations,
    numericalEvidence,
    evidenceItems,
    validationReport: buildValidationReport({
      duplicatesRemoved,
      missingValuesDetected: missingAbstracts,
      invalidChartsRejected: chartValidation.rejectedCount,
      temporalCoverage,
      corrections,
    }),
    charts: chartValidation.validCharts,
    tables,
    papers: dedupedPapers.slice(0, 24),
    methodology: narrative.methodology,
    limitations: narrative.limitations,
    relatedQuestions: narrative.relatedQuestions,
    providerStatuses: statuses,
    imageKey: heuristic.imageKey,
  };

  res.json(responsePayload);
});

app.get('/api/references/search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q || q.length < 2) {
    res.status(400).json({ error: 'Query parameter q must be at least 2 characters.' });
    return;
  }

  try {
    const [oa, pm, epmc, cr, ax] = await Promise.all([
      fetchOpenAlex(q, 8),
      fetchPubMed(q, 6),
      fetchEuropePmc(q, 6),
      fetchCrossref(q, 6),
      fetchArxiv(q, 6),
    ]);

    const { unique } = deduplicatePapers([
      ...oa.papers,
      ...pm.papers,
      ...epmc.papers,
      ...cr.papers,
      ...ax.papers,
    ]);

    res.json({
      query: q,
      papers: unique,
      providerStatuses: [oa.status, pm.status, epmc.status, cr.status, ax.status],
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Reference search failed upstream.',
    });
  }
});

app.get('/api/space/exoplanets', async (req: Request, res: Response) => {
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.round(rawLimit), 200) : 100;
  const method = typeof req.query.method === 'string' ? req.query.method : 'All';
  const search = typeof req.query.q === 'string' ? req.query.q : '';
  try {
    const result = await fetchNasaExoplanets({ limit, method, search });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'NASA Exoplanet Archive request failed.',
    });
  }
});

app.get('/api/climate/timeseries', async (req: Request, res: Response) => {
  const latRaw = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
  const lonRaw = typeof req.query.lon === 'string' ? req.query.lon.trim() : '';
  const lat = latRaw === '' ? Number.NaN : Number(latRaw);
  const lon = lonRaw === '' ? Number.NaN : Number(lonRaw);
  const maxYear = new Date().getFullYear() - 1;
  const rawStart = Number(req.query.startYear);
  const rawEnd = Number(req.query.endYear);
  const startYear = Number.isFinite(rawStart) ? rawStart : 1990;
  const endYear = Number.isFinite(rawEnd) ? rawEnd : maxYear;
  const granularity = req.query.granularity === 'monthly' ? 'monthly' : 'annual';

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    res.status(400).json({
      error: 'Valid numeric lat (-90..90) and lon (-180..180) query parameters are required.',
    });
    return;
  }

  try {
    const result = await fetchOpenMeteoClimate({
      latitude: lat,
      longitude: lon,
      startYear,
      endYear,
      granularity,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Open-Meteo climate request failed.',
    });
  }
});

app.get('/api/climate/geocode', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2) {
    res.status(400).json({ error: 'Query parameter q must be at least 2 characters.' });
    return;
  }
  try {
    const result = await searchOpenMeteoLocations(q);
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Location geocoding failed.',
    });
  }
});

app.get('/api/climate/live', async (req: Request, res: Response) => {
  const latRaw = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
  const lonRaw = typeof req.query.lon === 'string' ? req.query.lon.trim() : '';
  const lat = latRaw === '' ? Number.NaN : Number(latRaw);
  const lon = lonRaw === '' ? Number.NaN : Number(lonRaw);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    res.status(400).json({
      error: 'Valid numeric lat (-90..90) and lon (-180..180) query parameters are required.',
    });
    return;
  }
  try {
    const result = await fetchOpenMeteoCurrentAndHourly(lat, lon);
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Live weather model request failed.',
    });
  }
});

app.get('/api/climate/global-grid', async (_req: Request, res: Response) => {
  try {
    const result = await fetchOpenMeteoGlobalGrid();
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Global grid sampling failed.',
    });
  }
});

app.get('/api/climate/radar', async (_req: Request, res: Response) => {
  try {
    const result = await fetchRainViewerMetadata();
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'RainViewer radar metadata failed.',
    });
  }
});

app.get('/api/climate/satellite', async (_req: Request, res: Response) => {
  try {
    const result = await fetchSatelliteStatus();
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Satellite feed metadata failed.',
    });
  }
});

app.get('/api/climate/satellite-image/:productId', async (req: Request, res: Response) => {
  const productId = String(req.params.productId || '').trim();
  if (!/^[a-z0-9-]+$/i.test(productId)) {
    res.status(400).json({ error: 'Invalid satellite product identifier.' });
    return;
  }
  try {
    const img = await fetchAllowlistedSatelliteImage(productId);
    if (!img) {
      res.status(404).json({ error: 'Satellite product not available or not allowlisted.' });
      return;
    }
    res.setHeader('Content-Type', img.contentType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    if (img.lastModified) {
      res.setHeader('Last-Modified', img.lastModified);
    }
    res.send(img.buffer);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to retrieve satellite image.',
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SciVision server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SciVision server:', err);
  process.exit(1);
});

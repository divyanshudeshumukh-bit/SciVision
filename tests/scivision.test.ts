import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { routeDisciplineHeuristic } from '../server/providers.ts';
import {
  auditAndCorrectRouting,
  buildValidationReport,
  computeUnifiedResearchStatus,
  convertTemperatureUnit,
  deduplicatePapers,
  detectMissingInput,
  normalizeClimateRow,
  resolveLocationFromQuery,
  validateAndFilterCharts,
} from '../server/validation.ts';
import {
  buildResearchQueryPlan,
  extractLocationsFromQuery,
  filterRelevantPapers,
  matchKnownPresetLocation,
  normalizeNaturalQuery,
  selectBestGeocodedLocation,
} from '../server/intent.ts';
import type { DynamicChartSpec, GeoLocationResult, ScientificPaper } from '../server/types.ts';
import { buildSavedChartId } from '../src/hooks/useSciVisionStore.ts';
import { formatPaperApa, formatPaperBibtex } from '../src/services/api.ts';
import {
  IMD_INSAT_PRODUCTS,
  aggregateNasaPowerClimatology,
  isValidRainViewerHost,
  matchReferenceRegion,
  normalizeLocationAlias,
  parseCoordinateQuery,
} from '../server/climateLive.ts';
import { buildDataGroundedClimateExplanation } from '../server/climateInsights.ts';
import {
  CLIMATE_LAYERS,
  buildRadarTileUrl,
  formatCompassBearing,
  getLayerMeta,
  interpolateGridValue,
  isDataStale,
  latLonToVector3,
  sampleValueColor,
  vector3ToLatLon,
} from '../src/utils/climateAdapters.ts';

describe('routeDisciplineHeuristic', () => {
  it('routes biology/extremophile query to life-science APIs, not NASA exoplanets', () => {
    const r = routeDisciplineHeuristic(
      'How do living organisms survive in extreme environments?'
    );
    assert.equal(r.primaryDiscipline, 'Biology & Biotechnology');
    assert.equal(r.usePubMed, true);
    assert.equal(r.useEuropePmc, true);
    assert.equal(r.useNasaExoplanets, false);
    assert.equal(r.useOpenMeteo, false);
  });

  it('routes genetics/CRISPR query to Genetics, PubMed, Europe PMC, and UniProt', () => {
    const r = routeDisciplineHeuristic('Recent developments in Cas9 CRISPR gene editing');
    assert.equal(r.primaryDiscipline, 'Genetics & Molecular Science');
    assert.equal(r.usePubMed, true);
    assert.equal(r.useEuropePmc, true);
    assert.equal(r.useUniProt, true);
    assert.equal(r.useNasaExoplanets, false);
  });

  it('routes chemistry/caffeine query to Chemistry and PubChem', () => {
    const r = routeDisciplineHeuristic('Caffeine molecular structure and properties');
    assert.equal(r.primaryDiscipline, 'Chemistry');
    assert.equal(r.usePubChem, true);
    assert.equal(r.useCrossref, true);
  });

  it('routes astronomy/exoplanet query to NASA Exoplanet Archive and arXiv', () => {
    const r = routeDisciplineHeuristic('Compare atmospheric compositions of exoplanets');
    assert.equal(r.primaryDiscipline, 'Astronomy & Space Science');
    assert.equal(r.useNasaExoplanets, true);
    assert.equal(r.useArxiv, true);
  });

  it('routes physics/superconductivity query to Physics & Engineering and arXiv', () => {
    const r = routeDisciplineHeuristic('Explain the physics behind superconductivity');
    assert.equal(r.primaryDiscipline, 'Physics & Engineering');
    assert.equal(r.useArxiv, true);
    assert.equal(r.useNasaExoplanets, false);
  });

  it('routes climate/ocean query to Climate & Environmental Science and Open-Meteo', () => {
    const r = routeDisciplineHeuristic(
      'Relationship between ocean temperatures and marine biodiversity'
    );
    assert.ok(r.primaryDiscipline.includes('Biology') || r.primaryDiscipline.includes('Climate'));
    assert.equal(r.useOpenMeteo, true);
    assert.equal(r.useNasaExoplanets, false);
  });

  it('routes earth science, math, and interdisciplinary queries cleanly', () => {
    assert.equal(
      routeDisciplineHeuristic('Seismic tomography of volcanic mantle plumes').primaryDiscipline,
      'Earth Science & Geology'
    );
    assert.equal(
      routeDisciplineHeuristic('Bayesian spectral estimation for stochastic signals').primaryDiscipline,
      'Mathematics & Statistics'
    );
    const inter = routeDisciplineHeuristic('History of laboratory notebook archiving standards');
    assert.equal(inter.primaryDiscipline, 'Interdisciplinary Science');
    assert.equal(inter.useCrossref, true);
  });

  it('prevents physics temperature terms from routing to Open-Meteo climate archive', () => {
    const r = routeDisciplineHeuristic(
      'High-temperature superconductivity mechanisms in cuprates'
    );
    assert.equal(r.primaryDiscipline, 'Physics & Engineering');
    assert.equal(r.useOpenMeteo, false);
    assert.equal(r.useArxiv, true);
  });

  it('routes halide perovskite solar cells to Materials Science, not Biology or PubChem', () => {
    const r = routeDisciplineHeuristic(
      'Bandgap engineering of halide perovskite solar cells'
    );
    assert.equal(r.primaryDiscipline, 'Materials Science');
    assert.equal(r.usePubMed, false);
    assert.equal(r.useEuropePmc, false);
    assert.equal(r.usePubChem, false);
    assert.equal(r.useOpenMeteo, false);
    assert.equal(r.useArxiv, true);
  });

  it('classifies Neuroscience and Microbiology & Immunology accurately', () => {
    const neuro = routeDisciplineHeuristic(
      'Synaptic plasticity and hippocampal replay in episodic memory consolidation'
    );
    assert.equal(neuro.primaryDiscipline, 'Neuroscience');
    assert.equal(neuro.usePubMed, true);
    assert.equal(neuro.useEuropePmc, true);

    const micro = routeDisciplineHeuristic(
      'Antimicrobial resistance efflux pump mechanisms in Pseudomonas aeruginosa'
    );
    assert.equal(micro.primaryDiscipline, 'Microbiology & Immunology');
    assert.equal(micro.usePubMed, true);
    assert.equal(micro.useEuropePmc, true);
    assert.equal(micro.useUniProt, true);
  });
});

describe('auditAndCorrectRouting', () => {
  it('strips NASA Exoplanet Archive from biology queries lacking space terms', () => {
    const { corrected, corrections } = auditAndCorrectRouting({
      query: 'How do bacteria adapt to deep-sea hydrothermal vents?',
      primaryDiscipline: 'Biology & Biotechnology',
      requested: {
        openalex: true,
        pubmed: false,
        europePmc: false,
        crossref: false,
        arxiv: false,
        nasaExoplanets: true,
        openMeteo: false,
        pubchem: false,
        uniprot: false,
      },
    });
    assert.equal(corrected.nasaExoplanets, false);
    assert.equal(corrected.pubmed, true);
    assert.ok(corrections.some((c) => c.id === 'route-bio-exo-fix'));
    assert.ok(corrections.some((c) => c.id === 'route-bio-pubmed-fix'));
  });

  it('retains NASA Exoplanet Archive when biology query explicitly references exoplanets', () => {
    const { corrected } = auditAndCorrectRouting({
      query: 'Biosignatures and microbial survival on temperate exoplanets',
      primaryDiscipline: 'Biology & Biotechnology',
      requested: {
        openalex: true,
        pubmed: true,
        europePmc: true,
        crossref: false,
        arxiv: true,
        nasaExoplanets: true,
        openMeteo: false,
        pubchem: false,
        uniprot: false,
      },
    });
    assert.equal(corrected.nasaExoplanets, true);
  });

  it('disables Open-Meteo for Physics/Materials inquiries lacking explicit climate terms', () => {
    const { corrected, corrections } = auditAndCorrectRouting({
      query: 'High-temperature superconductivity phase diagram in cuprates',
      primaryDiscipline: 'Physics & Engineering',
      requested: {
        openalex: true,
        pubmed: false,
        europePmc: false,
        crossref: true,
        arxiv: true,
        nasaExoplanets: false,
        openMeteo: true,
        pubchem: false,
        uniprot: false,
      },
    });
    assert.equal(corrected.openMeteo, false);
    assert.ok(corrections.some((c) => c.id === 'route-phys-meteo-fix'));
  });
});

describe('detectMissingInput', () => {
  it('triggers NEEDS_INPUT prompt for local climate request missing a location', () => {
    const prompt = detectMissingInput('What is the local rainfall trend?');
    assert.ok(prompt);
    assert.equal(prompt.missingField, 'location');
    assert.ok(prompt.options.length >= 3);
  });

  it('does not trigger when a city, coordinates, or global/ocean scope is specified', () => {
    assert.equal(detectMissingInput('What is the local rainfall trend in Tokyo?'), undefined);
    assert.equal(detectMissingInput('Annual temperature in 35.68, 139.65'), undefined);
    assert.equal(detectMissingInput('Global ocean warming and marine biodiversity'), undefined);
  });
});

describe('convertTemperatureUnit', () => {
  it('converts Kelvin and Fahrenheit accurately to Celsius while preserving original value', () => {
    const kToC = convertTemperatureUnit(300, 'K', 'C');
    assert.equal(kToC.value, 26.85);
    assert.equal(kToC.originalValue, 300);
    assert.match(kToC.formula, /273\.15/);

    const fToC = convertTemperatureUnit(68, 'F', 'C');
    assert.equal(fToC.value, 20);
    assert.equal(fToC.originalValue, 68);
  });

  it('returns identity when source and target units match', () => {
    const id = convertTemperatureUnit(21.5, 'C', 'C');
    assert.equal(id.value, 21.5);
    assert.equal(id.formula, 'identity');
  });

  it('rejects negative Kelvin and non-finite inputs', () => {
    assert.throws(() => convertTemperatureUnit(-5, 'K', 'C'), /negative Kelvin/i);
    assert.throws(() => convertTemperatureUnit(Number.NaN, 'C', 'K'), /non-finite/i);
  });
});

describe('normalizeClimateRow', () => {
  it('maps period/time and temp aliases and converts Kelvin to Celsius with audit trail', () => {
    const { normalized, corrections } = normalizeClimateRow({
      period: '2024',
      temp: 288.15,
      unit: 'K',
    });
    assert.equal(normalized.timestamp, '2024');
    assert.equal(normalized.temperature, 15);
    assert.equal(normalized.originalTemperature, 288.15);
    assert.ok(corrections.some((c) => c.category === 'schema' && c.originalValue === 'period'));
    assert.ok(corrections.some((c) => c.category === 'schema' && c.originalValue === 'temp'));
    assert.ok(corrections.some((c) => c.category === 'unit' && c.correctedValue === '15 °C'));
  });
});

describe('validateAndFilterCharts', () => {
  it('rejects empty and non-numeric charts while keeping valid numeric series', () => {
    const charts: DynamicChartSpec[] = [
      {
        id: 'empty',
        title: 'Empty',
        description: '',
        kind: 'line',
        xKey: 'x',
        xLabel: 'X',
        yLabel: 'Y',
        series: [{ key: 'y', label: 'Y', color: '#22D3EE' }],
        source: 'Test',
        data: [],
      },
      {
        id: 'strings',
        title: 'Non-Numeric',
        description: '',
        kind: 'bar',
        xKey: 'x',
        xLabel: 'X',
        yLabel: 'Y',
        series: [{ key: 'y', label: 'Y', color: '#22D3EE' }],
        source: 'Test',
        data: [{ x: 'A', y: 'not-a-number' }],
      },
      {
        id: 'valid',
        title: 'Valid',
        description: '',
        kind: 'line',
        xKey: 'year',
        xLabel: 'Year',
        yLabel: 'Temp',
        series: [{ key: 'temp', label: 'Temp', color: '#22D3EE' }],
        source: 'Open-Meteo',
        data: [
          { year: '2020', temp: 14.2 },
          { year: '2021', temp: 14.5 },
        ],
      },
    ];
    const res = validateAndFilterCharts(charts);
    assert.equal(res.validCharts.length, 1);
    assert.equal(res.validCharts[0].id, 'valid');
    assert.equal(res.rejectedCount, 2);
    assert.equal(res.corrections.length, 2);
  });
});

describe('deduplicatePapers & buildValidationReport', () => {
  it('removes duplicates by DOI and title, counts missing abstracts, and calculates coverage', () => {
    const sample: ScientificPaper[] = [
      {
        id: '1',
        title: 'CRISPR Prime Editing in Mammalian Cells',
        authors: ['A. Researcher'],
        year: 2021,
        journal: 'Nature',
        doi: '10.1038/s41586-021-00001-1',
        url: 'https://doi.org/10.1038/s41586-021-00001-1',
        abstract: 'Valid abstract text.',
        source: 'OpenAlex',
      },
      {
        id: '2',
        title: 'CRISPR Prime Editing in Mammalian Cells (Duplicate DOI)',
        authors: ['A. Researcher'],
        year: 2021,
        journal: 'Nature',
        doi: '10.1038/S41586-021-00001-1',
        url: 'https://doi.org/10.1038/s41586-021-00001-1',
        abstract: 'Duplicate.',
        source: 'Crossref',
      },
      {
        id: '3',
        title: 'Prime Editing Clinical Progress',
        authors: ['B. Scientist'],
        year: 2024,
        journal: 'Science',
        url: 'https://pubmed.ncbi.nlm.nih.gov/12345/',
        abstract: '',
        source: 'PubMed',
      },
    ];

    const dedup = deduplicatePapers(sample);
    assert.equal(dedup.unique.length, 2);
    assert.equal(dedup.duplicatesRemoved, 1);
    assert.equal(dedup.missingAbstracts, 1);
    assert.equal(dedup.temporalCoverage, '2021–2024');

    const report = buildValidationReport({
      duplicatesRemoved: dedup.duplicatesRemoved,
      missingValuesDetected: dedup.missingAbstracts,
      invalidChartsRejected: 0,
      temporalCoverage: dedup.temporalCoverage,
      corrections: [],
    });
    assert.equal(report.passed, true);
    assert.equal(report.temporalCoverage, '2021–2024');
  });
});

describe('computeUnifiedResearchStatus', () => {
  it('computes NEEDS_INPUT, SUCCESS, PARTIAL, NO_RELEVANT_DATA, and PROVIDER_FAILURE', () => {
    assert.equal(
      computeUnifiedResearchStatus({
        hasClarification: true,
        totalRecords: 0,
        providerStatuses: [],
      }),
      'NEEDS_INPUT'
    );
    assert.equal(
      computeUnifiedResearchStatus({
        hasClarification: false,
        totalRecords: 12,
        providerStatuses: [{ status: 'complete' }, { status: 'complete' }],
      }),
      'SUCCESS'
    );
    assert.equal(
      computeUnifiedResearchStatus({
        hasClarification: false,
        totalRecords: 8,
        providerStatuses: [{ status: 'complete' }, { status: 'failed' }],
      }),
      'PARTIAL'
    );
    assert.equal(
      computeUnifiedResearchStatus({
        hasClarification: false,
        totalRecords: 0,
        providerStatuses: [{ status: 'partial' }, { status: 'partial' }],
      }),
      'NO_RELEVANT_DATA'
    );
    assert.equal(
      computeUnifiedResearchStatus({
        hasClarification: false,
        totalRecords: 0,
        providerStatuses: [{ status: 'failed' }, { status: 'failed' }],
      }),
      'PROVIDER_FAILURE'
    );
  });
});

describe('location resolution & regression checks', () => {
  it('resolves Paris, Berlin, California, Beijing, and Sydney instead of returning null', () => {
    assert.equal(resolveLocationFromQuery('Annual temperature in Paris')?.label, 'Paris, France');
    assert.equal(resolveLocationFromQuery('Climate data for Berlin')?.label, 'Berlin, Germany');
    assert.equal(resolveLocationFromQuery('Rainfall trend in California')?.label, 'California (Central Valley), USA');
    assert.equal(resolveLocationFromQuery('Temperature trend for Beijing')?.label, 'Beijing, China');
    assert.equal(resolveLocationFromQuery('Annual temperature in Sydney')?.label, 'Sydney, Australia');
  });

  it('triggers NEEDS_INPUT on rain trend, precipitation trend, and my area phrasing', () => {
    assert.ok(detectMissingInput('What is the rain trend?'));
    assert.ok(detectMissingInput('Show precipitation trend'));
    assert.ok(detectMissingInput('Annual temperature in my area'));
  });

  it('produces deterministic correction IDs in normalizeClimateRow', () => {
    const a = normalizeClimateRow({ period: '2023', temp: 290.15, unit: 'K' });
    const b = normalizeClimateRow({ period: '2023', temp: 290.15, unit: 'K' });
    assert.deepEqual(
      a.corrections.map((c) => c.id),
      b.corrections.map((c) => c.id)
    );
  });

  it('generates distinct saved chart IDs for long queries sharing a 20-char prefix', () => {
    const q1 = 'How do living organisms survive in deep-sea hydrothermal vents?';
    const q2 = 'How do living organisms survive in Antarctic subglacial lakes?';
    assert.notEqual(
      buildSavedChartId('pub-year-distribution', q1),
      buildSavedChartId('pub-year-distribution', q2)
    );
    assert.equal(
      buildSavedChartId('pub-year-distribution', q1),
      buildSavedChartId('pub-year-distribution', q1)
    );
  });

  it('formats APA and BibTeX safely without double periods or unescaped braces', () => {
    const paper: ScientificPaper = {
      id: 'test-1',
      title: 'Title with {braces}.',
      authors: [],
      year: 2024,
      journal: 'Journal Name.',
      doi: '10.1000/xyz123',
      url: 'https://doi.org/10.1000/xyz123',
      abstract: '',
      source: 'Crossref',
    };
    assert.equal(
      formatPaperApa(paper),
      'Authors unavailable (2024). Title with {braces}. Journal Name. https://doi.org/10.1000/xyz123'
    );
    const bib = formatPaperBibtex(paper);
    assert.match(bib, /title=\{Title with braces\.\}/);
    assert.match(bib, /author=\{Authors unavailable\}/);
  });
});

describe('live climate adapters & satellite security', () => {
  it('validates RainViewer tile hosts strictly against rainviewer.com', () => {
    assert.equal(isValidRainViewerHost('https://tilecache.rainviewer.com'), true);
    assert.equal(isValidRainViewerHost('https://evil.example.com'), false);
    assert.equal(isValidRainViewerHost('http://tilecache.rainviewer.com'), false);
  });

  it('keeps IMD INSAT allowlist scoped strictly to mausam.imd.gov.in HTTPS', () => {
    assert.ok(IMD_INSAT_PRODUCTS.length >= 6);
    for (const p of IMD_INSAT_PRODUCTS) {
      assert.match(p.url, /^https:\/\/mausam\.imd\.gov\.in\/Satellite\/[a-zA-Z0-9_]+\.jpg$/);
      assert.ok(['TIR-1', 'WV', 'VIS'].includes(p.channel));
    }
  });

  it('round-trips spherical latLonToVector3 and vector3ToLatLon accurately', () => {
    const cases: Array<[number, number]> = [
      [18.52, 73.86],
      [51.51, -0.13],
      [-33.87, 151.21],
      [0, 0],
      [64, -150],
    ];
    for (const [lat, lon] of cases) {
      const [x, y, z] = latLonToVector3(lat, lon, 1.8);
      const back = vector3ToLatLon(x, y, z);
      assert.ok(Math.abs(back.lat - lat) < 0.05, `lat mismatch ${lat} vs ${back.lat}`);
      assert.ok(Math.abs(back.lon - lon) < 0.05, `lon mismatch ${lon} vs ${back.lon}`);
    }
  });

  it('detects stale timestamps and formats compass bearings cleanly', () => {
    assert.equal(isDataStale(null), true);
    assert.equal(isDataStale('not-a-date'), true);
    assert.equal(isDataStale(new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), 45), true);
    assert.equal(isDataStale(new Date(Date.now() - 5 * 60 * 1000).toISOString(), 45), false);
    assert.equal(formatCompassBearing(0), '0° N');
    assert.equal(formatCompassBearing(270), '270° W');
    assert.equal(formatCompassBearing(null), '—');
  });

  it('interpolates global grid samples and builds valid RainViewer tile URLs', () => {
    const samples = [
      {
        lat: 10,
        lon: 70,
        temperature2mC: 28,
        relativeHumidityPct: 70,
        windSpeedKmh: 12,
        windDirectionDeg: 240,
        cloudCoverPct: 50,
        precipitationMm: 0.2,
      },
      {
        lat: 28,
        lon: 75,
        temperature2mC: 18,
        relativeHumidityPct: 55,
        windSpeedKmh: 8,
        windDirectionDeg: 310,
        cloudCoverPct: 20,
        precipitationMm: 0,
      },
    ];
    assert.equal(interpolateGridValue(10, 70, samples, 'temperature'), 28);
    const mid = interpolateGridValue(19, 72.5, samples, 'temperature');
    assert.ok(mid !== null && mid > 18 && mid < 28);
    assert.equal(sampleValueColor('precipitation', 0)[3], 0);
    const url = buildRadarTileUrl('https://tilecache.rainviewer.com/', {
      time: 123,
      isoTime: '2026-12-20T00:00:00.000Z',
      path: '/v2/radar/abc',
      kind: 'past',
    }, 2, 1, 1);
    assert.equal(url, 'https://tilecache.rainviewer.com/v2/radar/abc/256/2/1/1/2/1_1.png');
  });
});

describe('intent routing, allowlist isolation, location disambiguation & relevance filtering', () => {
  const ALL_ENABLED = {
    openalex: true,
    pubmed: true,
    europe_pmc: true,
    crossref: true,
    arxiv: true,
    nasa_exoplanets: true,
    open_meteo: true,
    pubchem: true,
    uniprot: true,
  };

  const planFor = (query: string, allowlist = ALL_ENABLED) =>
    buildResearchQueryPlan(query, allowlist, routeDisciplineHeuristic(query));

  it('routes "What\'s temperature in Delhi?" strictly to Open-Meteo weather even when all Settings providers are enabled', () => {
    const p = planFor("What's temperature in Delhi?");
    assert.equal(p.plan.intent, 'current_weather');
    assert.equal(p.plan.responseKind, 'weather');
    assert.deepEqual(p.extractedLocations, ['Delhi']);
    assert.deepEqual(p.plan.selectedProviders, ['open_meteo']);
    assert.equal(p.activeProviders.openMeteo, true);
    assert.equal(p.activeProviders.openalex, false);
    assert.equal(p.activeProviders.crossref, false);
    assert.equal(p.activeProviders.pubmed, false);
    assert.equal(p.activeProviders.europePmc, false);
    assert.equal(p.activeProviders.arxiv, false);
    assert.equal(p.activeProviders.nasaExoplanets, false);
    assert.equal(p.activeProviders.pubchem, false);
    assert.equal(p.activeProviders.uniprot, false);
    assert.equal(p.needsLocationInput, false);
  });

  it('routes core prompt weather queries exclusively to Open-Meteo', () => {
    const pune = planFor("What's the weather in Pune?");
    assert.equal(pune.plan.intent, 'current_weather');
    assert.equal(pune.plan.responseKind, 'weather');
    assert.deepEqual(pune.extractedLocations, ['Pune']);
    assert.deepEqual(pune.plan.selectedProviders, ['open_meteo']);

    const mumbai = planFor('Temp in Mumbai?');
    assert.equal(mumbai.plan.intent, 'current_weather');
    assert.equal(mumbai.plan.responseKind, 'weather');
    assert.deepEqual(mumbai.extractedLocations, ['Mumbai']);
    assert.deepEqual(mumbai.plan.selectedProviders, ['open_meteo']);

    const tokyo = planFor('Show rainfall in Tokyo.');
    assert.equal(tokyo.plan.intent, 'current_weather');
    assert.equal(tokyo.plan.responseKind, 'weather');
    assert.deepEqual(tokyo.extractedLocations, ['Tokyo']);
    assert.ok(tokyo.plan.requestedInfo.includes('precipitation'));
    assert.deepEqual(tokyo.plan.selectedProviders, ['open_meteo']);
  });

  it('routes scholarly research queries away from Open-Meteo and NASA exoplanets', () => {
    const synbio = planFor('Find research papers on synthetic biology.');
    assert.equal(synbio.plan.intent, 'scholarly_research');
    assert.equal(synbio.plan.responseKind, 'scholarly');
    assert.equal(synbio.activeProviders.openMeteo, false);
    assert.equal(synbio.activeProviders.nasaExoplanets, false);
    assert.equal(synbio.activeProviders.openalex, true);

    const crispr = planFor('Explain CRISPR gene editing.');
    assert.equal(crispr.plan.intent, 'scholarly_research');
    assert.equal(crispr.plan.responseKind, 'scholarly');
    assert.equal(crispr.activeProviders.pubmed, true);
    assert.equal(crispr.activeProviders.europePmc, true);
    assert.equal(crispr.activeProviders.uniprot, true);
    assert.equal(crispr.activeProviders.nasaExoplanets, false);
    assert.equal(crispr.activeProviders.openMeteo, false);
  });

  it('routes dataset catalog queries exclusively to the target data provider', () => {
    const exo = planFor('Show exoplanet discoveries.');
    assert.equal(exo.plan.intent, 'numerical_dataset');
    assert.equal(exo.plan.responseKind, 'numerical_dataset');
    assert.deepEqual(exo.plan.selectedProviders, ['nasa_exoplanets']);
    assert.equal(exo.activeProviders.openMeteo, false);
    assert.equal(exo.activeProviders.crossref, false);
  });

  it('routes historical climate comparison exclusively to Open-Meteo climate_dataset', () => {
    const cmp = planFor('Compare historical climate in Delhi and Mumbai.');
    assert.equal(cmp.plan.intent, 'climate_comparison');
    assert.equal(cmp.plan.responseKind, 'climate_dataset');
    assert.deepEqual(cmp.extractedLocations, ['Delhi', 'Mumbai']);
    assert.deepEqual(cmp.plan.selectedProviders, ['open_meteo']);
  });

  it('handles misspellings, informal phrasing, abbreviations, and rainfall comparison', () => {
    assert.match(normalizeNaturalQuery("Show today's humdity in tokoyo"), /humidity/i);
    assert.deepEqual(extractLocationsFromQuery('temprature in delli'), ['Delhi']);
    assert.deepEqual(extractLocationsFromQuery("show today's humdity in tokoyo"), ['Tokyo']);

    const london = planFor('Is it raining in London?');
    assert.equal(london.plan.intent, 'current_weather');
    assert.deepEqual(london.extractedLocations, ['London']);
    assert.ok(london.plan.requestedInfo.includes('precipitation'));

    const sg = planFor("What's the climate like in Singapore?");
    assert.equal(sg.plan.responseKind, 'weather');
    assert.deepEqual(sg.extractedLocations, ['Singapore']);
    assert.deepEqual(sg.plan.selectedProviders, ['open_meteo']);

    const cmpRain = planFor('Compare rainfall in Delhi and Mumbai.');
    assert.equal(cmpRain.plan.responseKind, 'weather');
    assert.deepEqual(cmpRain.extractedLocations, ['Delhi', 'Mumbai']);
    assert.deepEqual(cmpRain.plan.selectedProviders, ['open_meteo']);
  });

  it('returns NEEDS_INPUT with zero selected providers for missing or ambiguous locations', () => {
    for (const q of ["What's the weather?", 'Is it raining?', 'Weather in Springfield']) {
      const p = planFor(q);
      assert.equal(p.needsLocationInput, true, `Expected NEEDS_INPUT for "${q}"`);
      assert.equal(p.plan.responseKind, 'clarification');
      assert.equal(p.plan.selectedProviders.length, 0);
      assert.equal(p.activeProviders.openMeteo, false);
      assert.ok(p.clarification);
    }
  });

  it('respects opt-out Settings allowlist when user explicitly disables Open-Meteo', () => {
    const p = planFor("What's temperature in Delhi?", { ...ALL_ENABLED, open_meteo: false });
    assert.equal(p.activeProviders.openMeteo, false);
    assert.equal(p.plan.selectedProviders.length, 0);
  });

  it('never substitutes Mauna Loa for unknown cities and disambiguates multi-country matches', () => {
    assert.equal(matchKnownPresetLocation('UnknownCityXYZ'), null);
    assert.equal(matchKnownPresetLocation('Zxqvbnmville'), null);
    assert.equal(matchKnownPresetLocation('Delhi')?.country, 'India');

    const delhiCandidates: GeoLocationResult[] = [
      {
        id: 1,
        name: 'Delhi',
        latitude: 42.84,
        longitude: -80.49,
        country: 'Canada',
        countryCode: 'CA',
        admin1: 'Ontario',
        elevation: 240,
        timezone: 'America/Toronto',
        population: 5000,
      },
      {
        id: 2,
        name: 'Delhi',
        latitude: 28.65,
        longitude: 77.23,
        country: 'India',
        countryCode: 'IN',
        admin1: 'Delhi',
        elevation: 227,
        timezone: 'Asia/Kolkata',
        population: 10927986,
      },
    ];
    const resolvedDelhi = selectBestGeocodedLocation('Delhi', delhiCandidates);
    assert.equal(resolvedDelhi.selected?.country, 'India');

    const tiedCandidates: GeoLocationResult[] = [
      {
        id: 10,
        name: 'Santa Rosa',
        latitude: 38.44,
        longitude: -122.71,
        country: 'United States',
        countryCode: 'US',
        admin1: 'California',
        elevation: 50,
        timezone: 'America/Los_Angeles',
        population: 178000,
      },
      {
        id: 11,
        name: 'Santa Rosa',
        latitude: -36.62,
        longitude: -64.29,
        country: 'Argentina',
        countryCode: 'AR',
        admin1: 'La Pampa',
        elevation: 175,
        timezone: 'America/Argentina/Salta',
        population: 115000,
      },
    ];
    const ambiguous = selectBestGeocodedLocation('Santa Rosa', tiedCandidates);
    assert.equal(ambiguous.selected, null);
    assert.ok((ambiguous.ambiguousOptions?.length ?? 0) >= 2);
  });

  it('rejects off-topic scholarly hits via filterRelevantPapers while retaining matches', () => {
    const offTopic: ScientificPaper[] = [
      {
        id: 'off-1',
        title: 'Thermal Regulation in Medieval Brick Kilns of York',
        authors: ['J. Smith'],
        year: 2019,
        journal: 'Archaeometry',
        url: 'https://example.org/1',
        abstract: 'A historical analysis of kiln architecture.',
        source: 'Crossref',
      },
      {
        id: 'off-2',
        title: 'Quarterly Corporate Equity Variance in North America',
        authors: ['M. Lee'],
        year: 2022,
        journal: 'Finance Review',
        url: 'https://example.org/2',
        abstract: 'Statistical modeling of portfolio risk.',
        source: 'Crossref',
      },
      {
        id: 'on-1',
        title: 'CRISPR-Cas9 Gene Editing Platforms for Synthetic Biology',
        authors: ['A. Patel'],
        year: 2024,
        journal: 'Nature Biotechnology',
        url: 'https://example.org/3',
        abstract: 'Recent synthetic biology tools for programmable genome engineering.',
        source: 'OpenAlex',
      },
    ];

    const res = filterRelevantPapers('Find research papers on synthetic biology.', offTopic);
    assert.equal(res.relevant.length, 1);
    assert.equal(res.relevant[0].id, 'on-1');
    assert.equal(res.rejectedCount, 2);

    const nonsense = filterRelevantPapers('zxqvbnm qwertyuiop asdfghjkl 999888', offTopic);
    assert.equal(nonsense.relevant.length, 0);
    assert.equal(nonsense.rejectedCount, 3);
  });
});

describe('Climate Mode v2: location search, NASA POWER climatology, grounded explanations & IR layer', () => {
  it('parses direct coordinate strings and rejects out-of-range coordinates', () => {
    assert.deepEqual(parseCoordinateQuery('62.03, 129.73'), { latitude: 62.03, longitude: 129.73 });
    assert.deepEqual(parseCoordinateQuery('28.61 N, 77.21 E'), { latitude: 28.61, longitude: 77.21 });
    assert.deepEqual(parseCoordinateQuery('33.87°S, 151.21°E'), { latitude: -33.87, longitude: 151.21 });
    assert.equal(parseCoordinateQuery('95.0, 10.0'), null);
    assert.equal(parseCoordinateQuery('10.0, 210.0'), null);
    assert.equal(parseCoordinateQuery('Yakutsk, Russia'), null);
  });

  it('normalizes common location misspellings and resolves major geographic regions', () => {
    assert.equal(normalizeLocationAlias('Yacutsk'), 'Yakutsk');
    assert.equal(normalizeLocationAlias('yacutsk, Russia'), 'Yakutsk, Russia');
    assert.equal(normalizeLocationAlias('dehli'), 'Delhi');
    assert.equal(normalizeLocationAlias('sahra'), 'Sahara Desert');

    const arctic = matchReferenceRegion('Arctic Circle');
    assert.ok(arctic);
    assert.equal(arctic!.kind, 'region');
    assert.ok(arctic!.latitude > 65, 'Arctic Circle must be in polar latitude, not Texas street');

    const sahara = matchReferenceRegion('Sahara Desert');
    assert.ok(sahara);
    assert.equal(sahara!.source, 'reference_region');

    const himalayas = matchReferenceRegion('Himalayas');
    assert.ok(himalayas);
    assert.equal(himalayas!.kind, 'landmark');
  });

  it('aggregates NASA POWER climatology, converts -999 fill values to null, and converts wind m/s to km/h', () => {
    const paramMap = {
      T2M: {
        JAN: -37.4,
        FEB: -30.0,
        MAR: -18.0,
        APR: -4.0,
        MAY: 8.0,
        JUN: 16.0,
        JUL: 19.76,
        AUG: 15.0,
        SEP: 6.0,
        OCT: -7.0,
        NOV: -26.0,
        DEC: -35.0,
        ANN: -8.4,
      },
      PRECTOTCORR: {
        JAN: 0.35,
        FEB: 0.3,
        MAR: 0.25,
        APR: 0.35,
        MAY: 0.7,
        JUN: 1.3,
        JUL: 1.95,
        AUG: 1.4,
        SEP: 1.0,
        OCT: 0.7,
        NOV: 0.5,
        DEC: 0.4,
      },
      WS10M: {
        JAN: 2.0,
        JUL: -999,
        ANN: 2.5,
      },
      ALLSKY_SFC_SW_DWN: {
        JAN: 0.32,
        JUL: 5.43,
        ANN: 2.8,
      },
    };
    const res = aggregateNasaPowerClimatology(paramMap, -999);
    assert.equal(res.monthly.length, 12);
    assert.equal(res.monthly[0].windSpeedKmh, 7.2);
    assert.equal(res.monthly[6].windSpeedKmh, null);
    assert.equal(res.annual.tempMeanC, -8.4);
    assert.equal(res.annual.seasonalAmplitudeC, 57.16);
    assert.equal(res.annual.windSpeedKmh, 9);
    assert.equal(res.seasonal.length, 4);
    assert.equal(res.seasonal[0].season, 'DJF');
    assert.equal(res.seasonal[2].season, 'JJA');
    assert.ok(res.annual.annualPrecipMm !== null && res.annual.annualPrecipMm > 200);
  });

  it('produces honest data-grounded scientific explanations without inventing records', () => {
    const exp = buildDataGroundedClimateExplanation({
      location: {
        name: 'Yakutsk, Russia',
        country: 'Russia',
        latitude: 62.03,
        longitude: 129.73,
        elevation: 97,
        timezone: 'Asia/Yakutsk',
        kind: 'city',
      },
      current: {
        validTime: '2026-12-20T12:00:00Z',
        temperature2mC: -32.1,
        relativeHumidityPct: 76,
        windSpeedKmh: 8.4,
        cloudCoverPct: 40,
        precipitationMm: 0,
      },
      climatology: {
        periodRange: '2001-2025',
        sources: ['MERRA2'],
        annual: {
          tempMeanC: -8.4,
          tempMaxC: -3.1,
          tempMinC: -13.9,
          annualPrecipMm: 279,
          humidityPct: 71,
          windSpeedKmh: 9,
          solarIrradianceKwhM2Day: 2.8,
          seasonalAmplitudeC: 57.2,
        },
        monthly: [
          {
            month: 'Jan',
            monthIndex: 1,
            tempMeanC: -37.4,
            tempMaxC: -33.0,
            tempMinC: -42.0,
            precipMmDay: 0.35,
            precipMmMonth: 10.9,
            humidityPct: 76,
            windSpeedKmh: 7.2,
            solarIrradianceKwhM2Day: 0.32,
          },
          {
            month: 'Jul',
            monthIndex: 7,
            tempMeanC: 19.76,
            tempMaxC: 25.0,
            tempMinC: 14.0,
            precipMmDay: 1.95,
            precipMmMonth: 60.5,
            humidityPct: 62,
            windSpeedKmh: 9.5,
            solarIrradianceKwhM2Day: 5.43,
          },
        ],
        seasonal: [],
      },
      era5Summary: null,
      terrain: {
        centerElevationM: 97,
        minElevationM: 88,
        maxElevationM: 215,
        reliefM: 127,
        radiusDeg: 0.5,
      },
      activeCharts: [],
    });

    assert.equal(exp.mode, 'data_grounded_scientific');
    assert.match(exp.locationOverview, /Yakutsk/i);
    assert.match(exp.locationOverview, /97 m/);
    assert.match(exp.climateOverview, /-8\.4°C/);
    assert.ok(exp.interestingFacts.some((f) => f.includes('57.2')));
    assert.ok(exp.graphExplanations.length >= 2);
    assert.ok(exp.limitations.length >= 3);
  });

  it('exposes IR satellite layer with coverage and resolution metadata', () => {
    const ir = getLayerMeta('ir');
    assert.equal(ir.id, 'ir');
    assert.equal(ir.classification, 'Satellite IR');
    assert.ok(ir.coverage.length > 0);
    assert.ok(ir.resolution.length > 0);
    for (const layer of CLIMATE_LAYERS) {
      assert.ok(layer.coverage.length > 0, `missing coverage on ${layer.id}`);
      assert.ok(layer.resolution.length > 0, `missing resolution on ${layer.id}`);
    }
  });
});


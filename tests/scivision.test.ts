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
import type { DynamicChartSpec, ScientificPaper } from '../server/types.ts';
import { buildSavedChartId } from '../src/hooks/useSciVisionStore.ts';
import { formatPaperApa, formatPaperBibtex } from '../src/services/api.ts';
import {
  IMD_INSAT_PRODUCTS,
  isValidRainViewerHost,
} from '../server/climateLive.ts';
import {
  buildRadarTileUrl,
  formatCompassBearing,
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

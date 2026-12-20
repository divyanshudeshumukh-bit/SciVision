import type {
  ClarificationPrompt,
  DynamicChartSpec,
  MismatchCorrection,
  ResearchStatus,
  ScientificPaper,
  ValidationReport,
} from './types.ts';

export interface UnitConversionResult {
  value: number;
  originalValue: number;
  fromUnit: string;
  toUnit: string;
  formula: string;
}

/**
 * Mathematically validated temperature unit converter preserving original value.
 */
export function convertTemperatureUnit(
  value: number,
  fromUnit: 'K' | 'C' | 'F',
  toUnit: 'K' | 'C' | 'F'
): UnitConversionResult {
  if (!Number.isFinite(value)) {
    throw new Error(`Cannot convert non-finite temperature value: ${value}`);
  }
  if (fromUnit === 'K' && value < 0) {
    throw new Error(`Physical validation error: negative Kelvin temperature (${value} K)`);
  }
  if (fromUnit === toUnit) {
    return {
      value,
      originalValue: value,
      fromUnit,
      toUnit,
      formula: 'identity',
    };
  }

  let celsius = value;
  let toCFormula = '';
  if (fromUnit === 'K') {
    celsius = value - 273.15;
    toCFormula = 'C = K − 273.15';
  } else if (fromUnit === 'F') {
    celsius = ((value - 32) * 5) / 9;
    toCFormula = 'C = (F − 32) × 5/9';
  }

  let finalVal = celsius;
  let formula = toCFormula;
  if (toUnit === 'K') {
    finalVal = celsius + 273.15;
    formula = fromUnit === 'C' ? 'K = C + 273.15' : `${toCFormula}; K = C + 273.15`;
  } else if (toUnit === 'F') {
    finalVal = (celsius * 9) / 5 + 32;
    formula = fromUnit === 'C' ? 'F = (C × 9/5) + 32' : `${toCFormula}; F = (C × 9/5) + 32`;
  }

  return {
    value: Number(finalVal.toFixed(2)),
    originalValue: value,
    fromUnit,
    toUnit,
    formula,
  };
}

/**
 * Safe non-destructive schema normalization adapter for temperature time-series payloads.
 * Accepts common backend aliases (temp/temperature/temperature_2m_mean, time/timestamp/period).
 */
export function normalizeClimateRow(raw: Record<string, unknown>): {
  normalized: {
    timestamp: string;
    temperature: number | null;
    originalUnit?: string;
    originalTemperature?: number | null;
  };
  corrections: MismatchCorrection[];
} {
  const corrections: MismatchCorrection[] = [];

  let timestamp = '';
  if (typeof raw.timestamp === 'string') timestamp = raw.timestamp;
  else if (typeof raw.period === 'string') {
    timestamp = raw.period;
    corrections.push({
      id: `schema-period-${timestamp || 'row'}`,
      category: 'schema',
      severity: 'corrected',
      detected: 'Field "period" received where unified contract expects "timestamp".',
      actionTaken: 'Mapped "period" → "timestamp" via compatibility adapter while retaining raw field.',
      originalValue: 'period',
      correctedValue: 'timestamp',
    });
  } else if (typeof raw.time === 'string') {
    timestamp = raw.time;
    corrections.push({
      id: `schema-time-${timestamp || 'row'}`,
      category: 'schema',
      severity: 'corrected',
      detected: 'Field "time" received where unified contract expects "timestamp".',
      actionTaken: 'Mapped "time" → "timestamp" via compatibility adapter.',
      originalValue: 'time',
      correctedValue: 'timestamp',
    });
  }

  let tempRaw: unknown = raw.temperature;
  if (tempRaw === undefined) {
    if (raw.tempMeanC !== undefined) tempRaw = raw.tempMeanC;
    else if (raw.temp !== undefined) {
      tempRaw = raw.temp;
      corrections.push({
        id: `schema-temp-${timestamp || 'row'}`,
        category: 'schema',
        severity: 'corrected',
        detected: 'Field "temp" received where unified contract expects "temperature".',
        actionTaken: 'Mapped "temp" → "temperature" via compatibility adapter.',
        originalValue: 'temp',
        correctedValue: 'temperature',
      });
    } else if (raw.temperature_2m_mean !== undefined) {
      tempRaw = raw.temperature_2m_mean;
    }
  }

  const originalTemperature =
    typeof tempRaw === 'number' && Number.isFinite(tempRaw) ? tempRaw : null;
  let temperature = originalTemperature;
  const unit =
    typeof raw.unit === 'string'
      ? raw.unit.trim().toUpperCase().replace('°', '')
      : undefined;

  if (temperature !== null && (unit === 'K' || unit === 'F')) {
    try {
      const converted = convertTemperatureUnit(temperature, unit, 'C');
      temperature = converted.value;
      corrections.push({
        id: `unit-${timestamp}-${unit}`,
        category: 'unit',
        severity: 'corrected',
        detected: `Temperature supplied in ${unit} (${converted.originalValue} ${unit}); chart expects °C.`,
        actionTaken: `Converted using ${converted.formula} and preserved original measurement.`,
        originalValue: `${converted.originalValue} ${unit}`,
        correctedValue: `${converted.value} °C`,
      });
    } catch (err) {
      corrections.push({
        id: `unit-err-${timestamp}`,
        category: 'unit',
        severity: 'warning',
        detected: err instanceof Error ? err.message : 'Invalid temperature unit conversion',
        actionTaken: 'Preserved raw value without conversion.',
      });
    }
  }

  return {
    normalized: {
      timestamp,
      temperature,
      originalUnit: unit,
      originalTemperature,
    },
    corrections,
  };
}

/**
 * Validates and repairs provider routing mismatches (e.g. preventing biology queries
 * from hitting exoplanet astronomy APIs).
 */
export function auditAndCorrectRouting(params: {
  query: string;
  primaryDiscipline: string;
  requested: {
    openalex: boolean;
    pubmed: boolean;
    europePmc: boolean;
    crossref: boolean;
    arxiv: boolean;
    nasaExoplanets: boolean;
    openMeteo: boolean;
    pubchem: boolean;
    uniprot: boolean;
  };
}): {
  corrected: typeof params.requested;
  corrections: MismatchCorrection[];
} {
  const corrected = { ...params.requested };
  const corrections: MismatchCorrection[] = [];
  const q = params.query.toLowerCase();
  const disc = params.primaryDiscipline.toLowerCase();

  const mentionsSpaceExplicitly =
    /\b(exoplanet|planet|orbit|kepler|trappist|k2-18|star|galaxy|jwst|telescope|mars|jupiter|venus|saturn|cosmos|astronom|astrophys)/i.test(
      q
    );
  const isBiologyPrimary =
    disc.includes('biology') ||
    disc.includes('genetics') ||
    disc.includes('molecular') ||
    disc.includes('neuroscience') ||
    disc.includes('microbiology');

  if (isBiologyPrimary && corrected.nasaExoplanets && !mentionsSpaceExplicitly) {
    corrected.nasaExoplanets = false;
    corrections.push({
      id: 'route-bio-exo-fix',
      category: 'routing',
      severity: 'corrected',
      detected: `Biology/genetics query ("${params.primaryDiscipline}") was queued for NASA Exoplanet Archive.`,
      actionTaken:
        'Disabled NASA Exoplanet Archive and prioritized PubMed, Europe PMC, OpenAlex, and UniProt where appropriate.',
      originalValue: 'nasa_exoplanets=true',
      correctedValue: 'nasa_exoplanets=false',
    });
  }

  const isPhysicsOrMaterialsPrimary =
    disc.includes('physics') || disc.includes('materials') || disc.includes('engineering');
  const mentionsClimateExplicitly =
    /\b(climate|weather|rainfall|precipitation|monsoon|drought|warming|era5|atmosphere|ocean heat|sea level|arctic|svalbard|el nino)\b/i.test(
      q
    );
  if (isPhysicsOrMaterialsPrimary && corrected.openMeteo && !mentionsClimateExplicitly) {
    corrected.openMeteo = false;
    corrections.push({
      id: 'route-phys-meteo-fix',
      category: 'routing',
      severity: 'corrected',
      detected: `Physics/materials inquiry ("${params.primaryDiscipline}") was queued for Open-Meteo ERA5 climate archive.`,
      actionTaken:
        'Disabled Open-Meteo ERA5 so condensed-matter or engineering temperature terms are not plotted as Earth weather records.',
      originalValue: 'open_meteo=true',
      correctedValue: 'open_meteo=false',
    });
  }

  if (isBiologyPrimary && !corrected.pubmed && !corrected.europePmc) {
    corrected.pubmed = true;
    corrections.push({
      id: 'route-bio-pubmed-fix',
      category: 'routing',
      severity: 'corrected',
      detected: 'Life-science inquiry had no biomedical repository enabled.',
      actionTaken: 'Re-enabled PubMed / NCBI to ensure domain-relevant literature retrieval.',
    });
  }

  return { corrected, corrections };
}

/**
 * Known geographic places for detecting missing location in local climate requests.
 */
const KNOWN_LOCATIONS = [
  'global',
  'world',
  'earth',
  'arctic',
  'antarctic',
  'ocean',
  'mauna loa',
  'hawaii',
  'svalbard',
  'geneva',
  'delhi',
  'new delhi',
  'mumbai',
  'london',
  'tokyo',
  'paris',
  'berlin',
  'new york',
  'california',
  'amazon',
  'sahara',
  'europe',
  'asia',
  'africa',
  'australia',
  'tasmania',
  'india',
  'usa',
  'china',
  'pacific',
  'atlantic',
];

export const CLARIFICATION_LOCATIONS: {
  label: string;
  value: string;
  lat: number;
  lon: number;
}[] = [
  { label: 'Mauna Loa, Hawaii (Baseline)', value: 'mauna_loa', lat: 19.5362, lon: -155.5763 },
  { label: 'Svalbard, Arctic Circle', value: 'svalbard', lat: 78.2232, lon: 15.6267 },
  { label: 'New Delhi, India', value: 'new_delhi', lat: 28.6139, lon: 77.209 },
  { label: 'Geneva, Switzerland', value: 'geneva', lat: 46.2044, lon: 6.1432 },
  { label: 'Cape Grim, Tasmania', value: 'cape_grim', lat: -40.683, lon: 144.689 },
];

export function detectMissingInput(query: string): ClarificationPrompt | undefined {
  const q = query.trim().toLowerCase();

  // Only trigger NEEDS_INPUT for explicit local weather/station requests that omit the location
  const isLocalClimateRequest =
    /\b(local|my city|my region|my area|this city|here|weather trend|rainfall trend|rain trend|precipitation trend|temperature trend for|annual temperature in|climate data for)\b/i.test(
      q
    ) && !/\b(biodiversity|marine|ocean|global|planetary|co2|greenhouse|exoplanet)\b/i.test(q);

  const hasCoords = /-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+/.test(q);
  const hasKnownLocation = KNOWN_LOCATIONS.some((loc) => q.includes(loc));

  if (isLocalClimateRequest && !hasCoords && !hasKnownLocation) {
    return {
      missingField: 'location',
      reason: 'A location-specific climate analysis requires a city, region, or coordinates.',
      question: 'Which location or reference observatory should SciVision analyze?',
      options: CLARIFICATION_LOCATIONS.map((loc) => ({
        label: loc.label,
        value: loc.value,
        refinedQuery: `${query.replace(/[?.!]+$/, '')} at ${loc.label}`,
      })),
    };
  }

  return undefined;
}

export function resolveLocationFromQuery(query: string): {
  label: string;
  lat: number;
  lon: number;
} | null {
  const q = query.toLowerCase();
  const coordMatch = query.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return { label: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, lat, lon };
    }
  }
  const presets: Array<{ terms: string[]; label: string; lat: number; lon: number }> = [
    { terms: ['svalbard', 'arctic'], label: 'Svalbard, Arctic Circle', lat: 78.2232, lon: 15.6267 },
    { terms: ['new delhi', 'delhi'], label: 'New Delhi, India', lat: 28.6139, lon: 77.209 },
    { terms: ['mumbai'], label: 'Mumbai, India', lat: 19.076, lon: 72.8777 },
    { terms: ['london'], label: 'London, UK', lat: 51.5072, lon: -0.1276 },
    { terms: ['paris'], label: 'Paris, France', lat: 48.8566, lon: 2.3522 },
    { terms: ['berlin'], label: 'Berlin, Germany', lat: 52.52, lon: 13.405 },
    { terms: ['tokyo'], label: 'Tokyo, Japan', lat: 35.6762, lon: 139.6503 },
    { terms: ['beijing'], label: 'Beijing, China', lat: 39.9042, lon: 116.4074 },
    { terms: ['sydney'], label: 'Sydney, Australia', lat: -33.8688, lon: 151.2093 },
    { terms: ['new york'], label: 'New York, USA', lat: 40.7128, lon: -74.006 },
    { terms: ['california'], label: 'California (Central Valley), USA', lat: 36.7783, lon: -119.4179 },
    { terms: ['geneva'], label: 'Geneva, Switzerland', lat: 46.2044, lon: 6.1432 },
    { terms: ['cape grim', 'tasmania'], label: 'Cape Grim, Tasmania', lat: -40.683, lon: 144.689 },
    { terms: ['mauna loa', 'hawaii'], label: 'Mauna Loa, Hawaii', lat: 19.5362, lon: -155.5763 },
  ];
  for (const p of presets) {
    if (p.terms.some((t) => q.includes(t))) {
      return { label: p.label, lat: p.lat, lon: p.lon };
    }
  }
  return null;
}

/**
 * Validates that every emitted chart contains compatible numeric observations.
 * Prevents empty charts or attempting to plot string citations as scatter plots.
 */
export function validateAndFilterCharts(charts: DynamicChartSpec[]): {
  validCharts: DynamicChartSpec[];
  rejectedCount: number;
  corrections: MismatchCorrection[];
} {
  const validCharts: DynamicChartSpec[] = [];
  const corrections: MismatchCorrection[] = [];
  let rejectedCount = 0;

  for (const chart of charts) {
    if (!Array.isArray(chart.data) || chart.data.length === 0) {
      rejectedCount++;
      corrections.push({
        id: `chart-empty-${chart.id}`,
        category: 'visualisation',
        severity: 'corrected',
        detected: `Chart "${chart.title}" had zero observations.`,
        actionTaken: 'Suppressed empty chart so the interface only presents verified visualisations.',
      });
      continue;
    }

    const primaryKey = chart.yKey || chart.series[0]?.key;
    const numericCount = chart.data.filter((row) => {
      const val = row[primaryKey];
      return typeof val === 'number' && Number.isFinite(val);
    }).length;

    if (numericCount === 0) {
      rejectedCount++;
      corrections.push({
        id: `chart-nonnumeric-${chart.id}`,
        category: 'visualisation',
        severity: 'corrected',
        detected: `Chart "${chart.title}" contained no finite numeric values for "${primaryKey}".`,
        actionTaken: 'Rejected incompatible chart specification and retained raw records in table/reference view.',
      });
      continue;
    }

    validCharts.push(chart);
  }

  return { validCharts, rejectedCount, corrections };
}

/**
 * Deduplicates scholarly papers by normalized title & DOI while counting removals.
 */
export function deduplicatePapers(papers: ScientificPaper[]): {
  unique: ScientificPaper[];
  duplicatesRemoved: number;
  missingAbstracts: number;
  temporalCoverage?: string;
} {
  const seen = new Set<string>();
  const unique: ScientificPaper[] = [];
  let duplicatesRemoved = 0;
  let missingAbstracts = 0;
  const years: number[] = [];

  for (const p of papers) {
    const doiKey = p.doi ? `doi:${p.doi.toLowerCase().trim()}` : '';
    const titleKey = `title:${p.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 72)}`;
    const primaryKey = doiKey || titleKey;

    if (!titleKey || seen.has(primaryKey) || seen.has(titleKey)) {
      duplicatesRemoved++;
      continue;
    }
    seen.add(primaryKey);
    seen.add(titleKey);
    unique.push(p);

    if (!p.abstract) missingAbstracts++;
    if (typeof p.year === 'number' && p.year >= 1900 && p.year <= 2035) {
      years.push(p.year);
    }
  }

  let temporalCoverage: string | undefined;
  if (years.length > 0) {
    const minY = Math.min(...years);
    const maxY = Math.max(...years);
    temporalCoverage = minY === maxY ? `${minY}` : `${minY}–${maxY}`;
  }

  return { unique, duplicatesRemoved, missingAbstracts, temporalCoverage };
}

export function buildValidationReport(params: {
  duplicatesRemoved: number;
  missingValuesDetected: number;
  invalidChartsRejected: number;
  temporalCoverage?: string;
  corrections: MismatchCorrection[];
}): ValidationReport {
  const unitConversionsApplied = params.corrections.filter(
    (c) => c.category === 'unit' && c.severity === 'corrected'
  ).length;
  return {
    passed: params.corrections.every((c) => c.severity !== 'warning'),
    duplicatesRemoved: params.duplicatesRemoved,
    missingValuesDetected: params.missingValuesDetected,
    invalidChartsRejected: params.invalidChartsRejected,
    unitConversionsApplied,
    temporalCoverage: params.temporalCoverage,
    corrections: params.corrections,
  };
}

export function computeUnifiedResearchStatus(params: {
  hasClarification: boolean;
  totalRecords: number;
  providerStatuses: { status: string }[];
}): ResearchStatus {
  if (params.hasClarification) return 'NEEDS_INPUT';
  const complete = params.providerStatuses.filter((s) => s.status === 'complete').length;
  const failed = params.providerStatuses.filter((s) => s.status === 'failed').length;
  const total = params.providerStatuses.length;

  if (total > 0 && failed === total) return 'PROVIDER_FAILURE';
  if (params.totalRecords === 0 && failed === 0) return 'NO_RELEVANT_DATA';
  if (complete === total && params.totalRecords > 0) return 'SUCCESS';
  if (params.totalRecords > 0) return 'PARTIAL';
  return 'PROVIDER_FAILURE';
}

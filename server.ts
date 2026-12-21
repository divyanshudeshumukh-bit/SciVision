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
  fetchNasaPowerClimatology,
  fetchOpenMeteoCurrentAndHourly,
  fetchOpenMeteoGlobalGrid,
  fetchRainViewerMetadata,
  fetchSatelliteStatus,
  fetchSurroundingTerrain,
  searchOpenMeteoLocations,
} from './server/climateLive.ts';
import {
  ClimateExplainRequestSchema,
  generateClimateExplanation,
} from './server/climateInsights.ts';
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
  validateAndFilterCharts,
} from './server/validation.ts';
import {
  buildResearchQueryPlan,
  filterRelevantPapers,
  matchKnownPresetLocation,
  selectBestGeocodedLocation,
} from './server/intent.ts';
import type { WeatherResultEntry, WeatherResultLocation } from './server/types.ts';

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

async function resolveTargetLocation(
  requestedName: string
): Promise<{
  location: WeatherResultLocation | null;
  ambiguousOptions?: { label: string; value: string; queryHint: string }[];
  status: ProviderStatus;
}> {
  const coordMatch = requestedName.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    return {
      location: {
        name: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
        country: 'Coordinates',
        latitude: lat,
        longitude: lon,
        timezone: 'UTC',
        elevation: null,
        matchedFrom: requestedName,
      },
      status: {
        provider: 'open_meteo',
        label: 'Coordinate Resolution',
        status: 'complete',
        recordCount: 1,
        message: `Parsed coordinates ${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      },
    };
  }

  const geo = await searchOpenMeteoLocations(requestedName);
  if (geo.results.length > 0) {
    const picked = selectBestGeocodedLocation(requestedName, geo.results);
    if (picked.selected) {
      return { location: picked.selected, status: geo.status };
    }
    if (picked.ambiguousOptions && picked.ambiguousOptions.length > 0) {
      return {
        location: null,
        ambiguousOptions: picked.ambiguousOptions.map((o) => {
          const qualifier = [o.admin1, o.country].filter(Boolean).join(', ');
          return {
            label: `${o.name}, ${qualifier}`,
            value: String(o.id),
            queryHint: `${o.name}, ${qualifier}`,
          };
        }),
        status: {
          ...geo.status,
          status: 'partial',
          message: `Multiple locations matched "${requestedName}" across different countries.`,
        },
      };
    }
  }

  // Fallback ONLY to an exact matching known preset for the requested city (never Mauna Loa!)
  const preset = matchKnownPresetLocation(requestedName);
  if (preset) {
    return {
      location: preset,
      status: {
        provider: 'open_meteo',
        label: 'Location Resolution',
        status: 'partial',
        recordCount: 1,
        message: `Geocoding returned no hit; matched verified city coordinates for ${preset.name}, ${preset.country}.`,
      },
    };
  }

  return { location: null, status: geo.status };
}

function summarizeHourly(
  hourly: Awaited<ReturnType<typeof fetchOpenMeteoCurrentAndHourly>>['hourly']
) {
  const temps = hourly.map((h) => h.temperature2mC).filter((v): v is number => v !== null);
  const precips = hourly.map((h) => h.precipitationMm).filter((v): v is number => v !== null);
  const winds = hourly.map((h) => h.windSpeedKmh).filter((v): v is number => v !== null);
  return {
    minTempC: temps.length ? Number(Math.min(...temps).toFixed(1)) : null,
    maxTempC: temps.length ? Number(Math.max(...temps).toFixed(1)) : null,
    totalPrecipMm: precips.length
      ? Number(precips.reduce((a, b) => a + b, 0).toFixed(2))
      : null,
    maxWindKmh: winds.length ? Number(Math.max(...winds).toFixed(1)) : null,
    horizonHours: hourly.length,
  };
}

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

  // Step 1: Deterministic relevance-first intent recognition & execution planning
  // IMPORTANT: `userProviders` from Settings is treated strictly as an opt-out allowlist,
  // NEVER as a force-enable override for unrelated providers.
  const heuristic = routeDisciplineHeuristic(query);
  const queryPlan = buildResearchQueryPlan(query, userProviders, heuristic);

  // Step 2: Handle missing location or known ambiguous city name before calling any data provider
  if (queryPlan.needsLocationInput && queryPlan.clarification) {
    const responsePayload: ResearchResponse = {
      id: `res-${Date.now()}`,
      query,
      createdAt: new Date().toISOString(),
      status: 'NEEDS_INPUT',
      overallStatus: 'partial',
      intent: queryPlan.plan.intent,
      responseKind: 'clarification',
      executionPlan: queryPlan.plan,
      primaryDiscipline: queryPlan.plan.domain,
      secondaryDisciplines: [],
      routingRationale: queryPlan.routingRationale,
      searchTermsUsed: queryPlan.extractedLocations.length ? queryPlan.extractedLocations : [query],
      overview: queryPlan.clarification.reason,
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
            id: 'missing-or-ambiguous-location',
            category: 'data_quality',
            severity: 'info',
            detected: queryPlan.clarification.reason,
            actionTaken:
              'Requested explicit location specification instead of substituting Mauna Loa or another default station.',
          },
        ],
      }),
      clarification: queryPlan.clarification,
      charts: [],
      tables: [],
      papers: [],
      methodology: 'Intent recognition and location completeness check prior to provider dispatch.',
      limitations: [
        'A specific, unambiguous location is required for weather or local climate retrieval.',
      ],
      relatedQuestions: queryPlan.clarification.options.map((o) => o.refinedQuery),
      providerStatuses: [],
      imageKey: 'earthRadiation',
    };
    res.json(responsePayload);
    return;
  }

  // Step 3A: Live Weather & Forecast Execution Path (NO scholarly APIs, NO exoplanets, NO Mauna Loa fallback)
  if (queryPlan.plan.responseKind === 'weather') {
    if (!queryPlan.activeProviders.openMeteo) {
      res.json({
        id: `res-${Date.now()}`,
        query,
        createdAt: new Date().toISOString(),
        status: 'UNSUPPORTED',
        overallStatus: 'unavailable',
        intent: queryPlan.plan.intent,
        responseKind: 'weather',
        executionPlan: queryPlan.plan,
        primaryDiscipline: 'Climate & Meteorology',
        secondaryDisciplines: [],
        routingRationale:
          'Open-Meteo is disabled in Settings, so weather data could not be retrieved.',
        searchTermsUsed: queryPlan.extractedLocations,
        overview:
          'Open-Meteo is currently disabled in your Settings preferences. Re-enable Open-Meteo to answer live weather and forecast requests.',
        mainFindings: [],
        scientificExplanations: [],
        numericalEvidence: [],
        evidenceItems: [],
        validationReport: buildValidationReport({
          duplicatesRemoved: 0,
          missingValuesDetected: 0,
          invalidChartsRejected: 0,
          corrections: [],
        }),
        charts: [],
        tables: [],
        papers: [],
        methodology: 'Provider allowlist check.',
        limitations: ['Open-Meteo provider is disabled by user preference.'],
        relatedQuestions: [],
        providerStatuses: [],
        imageKey: 'earthRadiation',
      } satisfies ResearchResponse);
      return;
    }

    const targets = queryPlan.extractedLocations.slice(0, 4);
    const statuses: ProviderStatus[] = [];
    const resolvedTargets: WeatherResultLocation[] = [];
    const unresolvedNames: string[] = [];

    for (const rawName of targets) {
      const r = await resolveTargetLocation(rawName);
      statuses.push(r.status);
      if (r.ambiguousOptions && r.ambiguousOptions.length > 0 && targets.length === 1) {
        const prompt = {
          missingField: 'location' as const,
          reason: `"${rawName}" matches multiple locations in different countries.`,
          question: `Which "${rawName}" did you mean?`,
          options: r.ambiguousOptions.map((opt) => ({
            label: opt.label,
            value: opt.value,
            refinedQuery: query.replace(
              new RegExp(`\\b${rawName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'),
              opt.queryHint
            ),
          })),
        };
        res.json({
          id: `res-${Date.now()}`,
          query,
          createdAt: new Date().toISOString(),
          status: 'NEEDS_INPUT',
          overallStatus: 'partial',
          intent: queryPlan.plan.intent,
          responseKind: 'clarification',
          executionPlan: { ...queryPlan.plan, responseKind: 'clarification' },
          primaryDiscipline: 'Climate & Meteorology',
          secondaryDisciplines: [],
          routingRationale: `Geocoding returned multiple equally prominent matches for "${rawName}".`,
          searchTermsUsed: [rawName],
          overview: prompt.reason,
          mainFindings: [],
          scientificExplanations: [],
          numericalEvidence: [],
          evidenceItems: [],
          validationReport: buildValidationReport({
            duplicatesRemoved: 0,
            missingValuesDetected: 1,
            invalidChartsRejected: 0,
            corrections: [],
          }),
          clarification: prompt,
          charts: [],
          tables: [],
          papers: [],
          methodology: 'Geocoding disambiguation check before weather retrieval.',
          limitations: ['Clarification required to avoid returning data for the wrong country.'],
          relatedQuestions: prompt.options.map((o) => o.refinedQuery),
          providerStatuses: statuses,
          imageKey: 'earthRadiation',
        } satisfies ResearchResponse);
        return;
      }
      if (r.location) resolvedTargets.push(r.location);
      else unresolvedNames.push(rawName);
    }

    if (resolvedTargets.length === 0) {
      const anyFailed = statuses.some((s) => s.status === 'failed');
      const finalStatus = anyFailed ? 'PROVIDER_FAILURE' : 'NO_RELEVANT_DATA';
      res.json({
        id: `res-${Date.now()}`,
        query,
        createdAt: new Date().toISOString(),
        status: finalStatus,
        overallStatus: anyFailed ? 'failed' : 'unavailable',
        intent: queryPlan.plan.intent,
        responseKind: 'weather',
        executionPlan: queryPlan.plan,
        primaryDiscipline: 'Climate & Meteorology',
        secondaryDisciplines: [],
        routingRationale: queryPlan.routingRationale,
        searchTermsUsed: targets,
        overview: anyFailed
          ? `Could not resolve "${targets.join(', ')}" because the geocoding service failed. No substitute location was used.`
          : `No geographic location matched "${targets.join(', ')}". SciVision did not substitute Mauna Loa or any unrelated station.`,
        mainFindings: [],
        scientificExplanations: [],
        numericalEvidence: [],
        evidenceItems: [],
        validationReport: buildValidationReport({
          duplicatesRemoved: 0,
          missingValuesDetected: targets.length,
          invalidChartsRejected: 0,
          corrections: [
            {
              id: 'geo-no-match',
              category: 'data_quality',
              severity: 'warning',
              detected: `Unable to match location(s): ${targets.join(', ')}`,
              actionTaken: 'Returned honest empty result rather than substituting an unrelated station.',
            },
          ],
        }),
        charts: [],
        tables: [],
        papers: [],
        methodology: 'Open-Meteo Geocoding location resolution.',
        limitations: ['Check spelling or include country/state name (e.g., "Delhi, India").'],
        relatedQuestions: [],
        providerStatuses: statuses,
        imageKey: 'earthRadiation',
      } satisfies ResearchResponse);
      return;
    }

    const weatherResults: WeatherResultEntry[] = [];
    const weatherCallResults = await Promise.all(
      resolvedTargets.map(async (loc) => {
        const w = await fetchOpenMeteoCurrentAndHourly(loc.latitude, loc.longitude);
        return { loc, w };
      })
    );

    const numericalEvidence: NumericEvidence[] = [];
    const evidenceItems: EvidenceItem[] = [];
    const candidateCharts: DynamicChartSpec[] = [];
    const tables: ResearchTableSpec[] = [];
    let validLocationCount = 0;
    let failedLocationCount = unresolvedNames.length;
    let invalidTempCount = 0;

    for (const { loc, w } of weatherCallResults) {
      statuses.push({ ...w.status, label: `Open-Meteo Weather (${loc.name})` });
      if (!w.current) {
        failedLocationCount++;
        continue;
      }
      if (
        w.current.temperature2mC === null ||
        !Number.isFinite(w.current.temperature2mC)
      ) {
        invalidTempCount++;
      } else {
        validLocationCount++;
      }
      const forecastSummary = summarizeHourly(w.hourly);
      weatherResults.push({
        location: loc,
        current: w.current,
        hourly: w.hourly,
        requestedFocus: queryPlan.requestedVariables,
        forecastSummary,
      });

      const placeLabel = [loc.name, loc.country].filter(Boolean).join(', ');
      if (w.current.temperature2mC !== null) {
        numericalEvidence.push({
          label: `${loc.name} Temperature`,
          value: w.current.temperature2mC.toFixed(1),
          unit: '°C',
          source: 'Open-Meteo Forecast Model',
          kind: 'estimated_value',
          context: placeLabel,
        });
      }
      if (w.current.relativeHumidityPct !== null) {
        numericalEvidence.push({
          label: `${loc.name} Humidity`,
          value: String(Math.round(w.current.relativeHumidityPct)),
          unit: '%',
          source: 'Open-Meteo Forecast Model',
          kind: 'estimated_value',
        });
      }
      if (w.current.windSpeedKmh !== null) {
        numericalEvidence.push({
          label: `${loc.name} Wind`,
          value: w.current.windSpeedKmh.toFixed(1),
          unit: 'km/h',
          source: 'Open-Meteo Forecast Model',
          kind: 'estimated_value',
        });
      }
      if (w.current.precipitationMm !== null) {
        numericalEvidence.push({
          label: `${loc.name} Precipitation`,
          value: w.current.precipitationMm.toFixed(2),
          unit: 'mm',
          source: 'Open-Meteo Forecast Model',
          kind: 'estimated_value',
        });
      }

      evidenceItems.push({
        id: `ev-weather-${loc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        kind: 'estimated_value',
        label: `${placeLabel} live model weather`,
        detail: `Model estimate valid ${w.current.validTime} (${loc.latitude.toFixed(2)}°, ${loc.longitude.toFixed(2)}°, ${loc.timezone}).`,
        source: 'Open-Meteo Forecast Model (best-match NWP)',
      });
    }

    // Build weather-only charts tailored to the query variables & number of locations
    if (weatherResults.length === 1) {
      const entry = weatherResults[0];
      const vars = queryPlan.requestedVariables;
      const focusTemp = vars.includes('temperature');
      const focusRain = vars.includes('precipitation');
      const focusHumidity = vars.includes('humidity');
      const focusWind = vars.includes('wind');
      const isGeneralWeather = focusTemp && focusRain && focusHumidity;

      const hourlyRows = entry.hourly.slice(0, 24).map((h) => ({
        time: `${h.time.slice(11, 16)} UTC`,
        temperature2mC: h.temperature2mC,
        precipitationMm: h.precipitationMm,
        relativeHumidityPct: h.relativeHumidityPct,
        windSpeedKmh: h.windSpeedKmh,
      }));

      if (focusRain && (!focusTemp || isGeneralWeather)) {
        if (isGeneralWeather) {
          candidateCharts.push({
            id: 'weather-hourly-temp',
            title: `${entry.location.name}: 24-Hour Temperature Forecast`,
            description: `Hourly 2 m model temperature forecast (UTC) at ${entry.location.latitude.toFixed(2)}°, ${entry.location.longitude.toFixed(2)}°.`,
            kind: 'area',
            xKey: 'time',
            xLabel: 'Time (UTC)',
            yLabel: 'Temperature',
            yUnit: '°C',
            series: [{ key: 'temperature2mC', label: 'Temp (°C)', color: '#22D3EE', unit: '°C' }],
            source: 'Open-Meteo Forecast Model',
            data: hourlyRows,
          });
        }
        candidateCharts.push({
          id: 'weather-hourly-precip',
          title: `${entry.location.name}: 24-Hour Precipitation Forecast`,
          description: `Hourly model precipitation forecast (UTC) at ${entry.location.latitude.toFixed(2)}°, ${entry.location.longitude.toFixed(2)}°.`,
          kind: 'bar',
          xKey: 'time',
          xLabel: 'Time (UTC)',
          yLabel: 'Precipitation',
          yUnit: 'mm',
          series: [{ key: 'precipitationMm', label: 'Precipitation (mm)', color: '#38BDF8', unit: 'mm' }],
          source: 'Open-Meteo Forecast Model',
          data: hourlyRows,
        });
      } else if (focusHumidity && !focusTemp) {
        candidateCharts.push({
          id: 'weather-hourly-humidity',
          title: `${entry.location.name}: 24-Hour Relative Humidity`,
          description: `Hourly model relative humidity (UTC) for ${entry.location.name}, ${entry.location.country}.`,
          kind: 'area',
          xKey: 'time',
          xLabel: 'Time (UTC)',
          yLabel: 'Relative Humidity',
          yUnit: '%',
          series: [{ key: 'relativeHumidityPct', label: 'Humidity (%)', color: '#2DD4BF', unit: '%' }],
          source: 'Open-Meteo Forecast Model',
          data: hourlyRows,
        });
      } else if (focusWind && !focusTemp) {
        candidateCharts.push({
          id: 'weather-hourly-wind',
          title: `${entry.location.name}: 24-Hour Wind Speed Forecast`,
          description: `Hourly 10 m model wind speed (UTC) for ${entry.location.name}, ${entry.location.country}.`,
          kind: 'line',
          xKey: 'time',
          xLabel: 'Time (UTC)',
          yLabel: 'Wind Speed',
          yUnit: 'km/h',
          series: [{ key: 'windSpeedKmh', label: 'Wind Speed (km/h)', color: '#22D3EE', unit: 'km/h' }],
          source: 'Open-Meteo Forecast Model',
          data: hourlyRows,
        });
      } else {
        candidateCharts.push({
          id: 'weather-hourly-temp',
          title: `${entry.location.name}: 24-Hour Temperature Forecast`,
          description: `Hourly 2 m model temperature forecast (UTC) at ${entry.location.latitude.toFixed(2)}°, ${entry.location.longitude.toFixed(2)}°.`,
          kind: 'area',
          xKey: 'time',
          xLabel: 'Time (UTC)',
          yLabel: 'Temperature',
          yUnit: '°C',
          series: [{ key: 'temperature2mC', label: 'Temp (°C)', color: '#22D3EE', unit: '°C' }],
          source: 'Open-Meteo Forecast Model',
          data: hourlyRows,
        });
      }
    } else if (weatherResults.length >= 2) {
      const compareRain = queryPlan.requestedVariables.includes('precipitation');
      const palette = ['#22D3EE', '#F59E0B', '#10B981', '#A78BFA'];
      const maxSteps = Math.min(24, ...weatherResults.map((r) => r.hourly.length));
      const rows: Record<string, string | number | null>[] = [];
      for (let i = 0; i < maxSteps; i++) {
        const row: Record<string, string | number | null> = {
          time: `${weatherResults[0].hourly[i]?.time.slice(11, 16) ?? i} UTC`,
        };
        for (const entry of weatherResults) {
          const key = entry.location.name.replace(/\s+/g, '_');
          row[key] = compareRain
            ? entry.hourly[i]?.precipitationMm ?? null
            : entry.hourly[i]?.temperature2mC ?? null;
        }
        rows.push(row);
      }
      candidateCharts.push({
        id: compareRain ? 'weather-compare-precip' : 'weather-compare-temp',
        title: `${weatherResults.map((r) => r.location.name).join(' vs ')}: 24-Hour ${
          compareRain ? 'Precipitation' : 'Temperature'
        } Forecast`,
        description: 'Side-by-side hourly Open-Meteo model forecast comparison (UTC).',
        kind: compareRain ? 'bar' : 'line',
        xKey: 'time',
        xLabel: 'Time (UTC)',
        yLabel: compareRain ? 'Precipitation' : 'Temperature',
        yUnit: compareRain ? 'mm' : '°C',
        series: weatherResults.map((entry, idx) => ({
          key: entry.location.name.replace(/\s+/g, '_'),
          label: entry.location.name,
          color: palette[idx % palette.length],
          unit: compareRain ? 'mm' : '°C',
        })),
        source: 'Open-Meteo Forecast Model',
        data: rows,
      });

      tables.push({
        id: 'weather-comparison-table',
        title: 'Current Weather Conditions Comparison',
        source: 'Open-Meteo Forecast Model',
        columns: [
          { key: 'location', label: 'Location' },
          { key: 'temperature', label: 'Temp (°C)' },
          { key: 'humidity', label: 'Humidity (%)' },
          { key: 'wind', label: 'Wind (km/h)' },
          { key: 'clouds', label: 'Cloud Cover (%)' },
          { key: 'precip', label: 'Precip (mm)' },
          { key: 'validTime', label: 'Model Time (UTC)' },
        ],
        rows: weatherResults.map((e) => ({
          location: `${e.location.name}, ${e.location.country}`,
          temperature: e.current?.temperature2mC ?? null,
          humidity: e.current?.relativeHumidityPct ?? null,
          wind: e.current?.windSpeedKmh ?? null,
          clouds: e.current?.cloudCoverPct ?? null,
          precip: e.current?.precipitationMm ?? null,
          validTime: e.current?.validTime ?? '—',
        })),
      });
    }

    const chartValidation = validateAndFilterCharts(candidateCharts);
    corrections.push(...chartValidation.corrections);

    const status =
      validLocationCount === 0 && invalidTempCount > 0
        ? 'VALIDATION_FAILURE'
        : validLocationCount === 0
        ? 'PROVIDER_FAILURE'
        : failedLocationCount > 0 || invalidTempCount > 0
        ? 'PARTIAL'
        : 'SUCCESS';

    const mainFindings = weatherResults.map((e) => {
      const c = e.current!;
      const parts: string[] = [];
      if (c.temperature2mC !== null) parts.push(`${c.temperature2mC.toFixed(1)} °C`);
      if (c.relativeHumidityPct !== null) parts.push(`${Math.round(c.relativeHumidityPct)}% humidity`);
      if (c.windSpeedKmh !== null) parts.push(`${c.windSpeedKmh.toFixed(1)} km/h wind`);
      if (c.cloudCoverPct !== null) parts.push(`${Math.round(c.cloudCoverPct)}% cloud cover`);
      if (c.precipitationMm !== null) parts.push(`${c.precipitationMm.toFixed(2)} mm precipitation`);
      return `${e.location.name}, ${e.location.country}: ${parts.join(' · ')} (model time ${c.validTime}).`;
    });

    const overview =
      weatherResults.length > 0
        ? `Live model-based weather estimate for ${weatherResults
            .map((e) => `${e.location.name}, ${e.location.country}`)
            .join(' and ')} from Open-Meteo (not a raw local station gauge reading). Scholarly literature and unrelated astronomy databases were excluded by the intent planner.`
        : 'No valid weather readings could be retrieved for the requested location(s).';

    res.json({
      id: `res-${Date.now()}`,
      query,
      createdAt: new Date().toISOString(),
      status,
      overallStatus:
        status === 'SUCCESS' ? 'complete' : status === 'PARTIAL' ? 'partial' : 'failed',
      intent: queryPlan.plan.intent,
      responseKind: 'weather',
      executionPlan: queryPlan.plan,
      weatherResults,
      filteredOutCount: 0,
      primaryDiscipline: 'Climate & Meteorology',
      secondaryDisciplines: [],
      routingRationale: queryPlan.routingRationale,
      searchTermsUsed: resolvedTargets.map((l) => l.name),
      overview,
      mainFindings,
      scientificExplanations: [],
      numericalEvidence: numericalEvidence.slice(0, 8),
      evidenceItems,
      validationReport: buildValidationReport({
        duplicatesRemoved: 0,
        missingValuesDetected: invalidTempCount,
        invalidChartsRejected: chartValidation.rejectedCount,
        corrections,
      }),
      charts: chartValidation.validCharts,
      tables,
      papers: [],
      methodology:
        'Geocoded named location(s) via Open-Meteo Geocoding API, then retrieved best-match NWP current conditions and 48-hour hourly forecast from Open-Meteo Forecast API. Excluded all non-weather scientific APIs.',
      limitations: [
        'Open-Meteo current values are numerical weather model estimates (~15-min model timing), not direct physical ground-station observations.',
        ...(unresolvedNames.length > 0
          ? [`Could not resolve requested location(s): ${unresolvedNames.join(', ')}.`]
          : []),
      ],
      relatedQuestions:
        weatherResults.length === 1
          ? [
              `Compare historical climate in ${weatherResults[0].location.name} and Mumbai`,
              `What is the weather forecast tomorrow in ${weatherResults[0].location.name}?`,
            ]
          : [],
      providerStatuses: statuses,
      imageKey: 'earthRadiation',
    } satisfies ResearchResponse);
    return;
  }

  // Step 3B: Historical Climate / Climate Comparison Path (ERA5 only — NO scholarly APIs, NO exoplanets)
  if (queryPlan.plan.responseKind === 'climate_dataset') {
    if (!queryPlan.activeProviders.openMeteo) {
      res.json({
        id: `res-${Date.now()}`,
        query,
        createdAt: new Date().toISOString(),
        status: 'UNSUPPORTED',
        overallStatus: 'unavailable',
        intent: queryPlan.plan.intent,
        responseKind: 'climate_dataset',
        executionPlan: queryPlan.plan,
        primaryDiscipline: 'Climate & Environmental Science',
        secondaryDisciplines: [],
        routingRationale: 'Open-Meteo is disabled in Settings.',
        searchTermsUsed: queryPlan.extractedLocations,
        overview: 'Re-enable Open-Meteo in Settings to retrieve historical ERA5 climate records.',
        mainFindings: [],
        scientificExplanations: [],
        numericalEvidence: [],
        evidenceItems: [],
        validationReport: buildValidationReport({
          duplicatesRemoved: 0,
          missingValuesDetected: 0,
          invalidChartsRejected: 0,
          corrections: [],
        }),
        charts: [],
        tables: [],
        papers: [],
        methodology: 'Provider allowlist check.',
        limitations: ['Open-Meteo ERA5 provider is disabled in Settings.'],
        relatedQuestions: [],
        providerStatuses: [],
        imageKey: 'earthRadiation',
      } satisfies ResearchResponse);
      return;
    }

    const targets = queryPlan.extractedLocations.slice(0, 4);
    const maxYear = new Date().getFullYear() - 1;
    const startYear = queryPlan.timeRange?.startYear ?? 1995;
    const endYear = queryPlan.timeRange?.endYear ?? maxYear;
    const statuses: ProviderStatus[] = [];
    const resolvedTargets: WeatherResultLocation[] = [];
    const unresolvedNames: string[] = [];

    for (const rawName of targets) {
      const r = await resolveTargetLocation(rawName);
      statuses.push(r.status);
      if (r.location) resolvedTargets.push(r.location);
      else unresolvedNames.push(rawName);
    }

    if (resolvedTargets.length === 0) {
      const anyFailed = statuses.some((s) => s.status === 'failed');
      res.json({
        id: `res-${Date.now()}`,
        query,
        createdAt: new Date().toISOString(),
        status: anyFailed ? 'PROVIDER_FAILURE' : 'NO_RELEVANT_DATA',
        overallStatus: anyFailed ? 'failed' : 'unavailable',
        intent: queryPlan.plan.intent,
        responseKind: 'climate_dataset',
        executionPlan: queryPlan.plan,
        primaryDiscipline: 'Climate & Environmental Science',
        secondaryDisciplines: [],
        routingRationale: queryPlan.routingRationale,
        searchTermsUsed: targets,
        overview: `No location matched "${targets.join(', ')}" for historical ERA5 analysis. No substitute station was used.`,
        mainFindings: [],
        scientificExplanations: [],
        numericalEvidence: [],
        evidenceItems: [],
        validationReport: buildValidationReport({
          duplicatesRemoved: 0,
          missingValuesDetected: targets.length,
          invalidChartsRejected: 0,
          corrections: [],
        }),
        charts: [],
        tables: [],
        papers: [],
        methodology: 'Open-Meteo Geocoding resolution.',
        limitations: ['Verify place name spelling or add country/state.'],
        relatedQuestions: [],
        providerStatuses: statuses,
        imageKey: 'earthRadiation',
      } satisfies ResearchResponse);
      return;
    }

    const eraResults = await Promise.all(
      resolvedTargets.map(async (loc) => {
        const era = await fetchOpenMeteoClimate({
          latitude: loc.latitude,
          longitude: loc.longitude,
          startYear,
          endYear,
          granularity: 'annual',
        });
        return { loc, era };
      })
    );

    const weatherResults: WeatherResultEntry[] = [];
    const numericalEvidence: NumericEvidence[] = [];
    const evidenceItems: EvidenceItem[] = [];
    const candidateCharts: DynamicChartSpec[] = [];
    const tables: ResearchTableSpec[] = [];
    const validSeries: Array<{
      loc: WeatherResultLocation;
      points: Awaited<ReturnType<typeof fetchOpenMeteoClimate>>['points'];
    }> = [];

    for (const { loc, era } of eraResults) {
      statuses.push({ ...era.status, label: `Open-Meteo ERA5 (${loc.name})` });
      if (era.points.length > 0) {
        validSeries.push({ loc, points: era.points });
        const temps = era.points
          .map((p) => p.tempMeanC)
          .filter((v): v is number => v !== null);
        const precips = era.points
          .map((p) => p.precipitationMm)
          .filter((v): v is number => v !== null);
        const latest = era.points[era.points.length - 1];
        const meanTemp = temps.length
          ? Number((temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(2))
          : null;
        const meanPrecip = precips.length
          ? Number((precips.reduce((a, b) => a + b, 0) / precips.length).toFixed(1))
          : null;
        weatherResults.push({
          location: { ...loc, elevation: era.elevation ?? loc.elevation },
          current: null,
          hourly: [],
          requestedFocus: queryPlan.requestedVariables,
          historicalSummary: {
            startYear,
            endYear,
            meanTempC: meanTemp,
            meanAnnualPrecipMm: meanPrecip,
            latestYear: latest.period,
            latestMeanTempC: latest.tempMeanC,
          },
        });
        if (meanTemp !== null) {
          numericalEvidence.push({
            label: `${loc.name} Mean (${startYear}–${endYear})`,
            value: meanTemp.toFixed(2),
            unit: '°C',
            source: 'Open-Meteo ERA5',
            kind: 'retrieved_dataset',
          });
        }
        if (meanPrecip !== null) {
          numericalEvidence.push({
            label: `${loc.name} Mean Annual Precip`,
            value: meanPrecip.toFixed(1),
            unit: 'mm/yr',
            source: 'Open-Meteo ERA5',
            kind: 'retrieved_dataset',
          });
        }
        evidenceItems.push({
          id: `ev-era-${loc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          kind: 'retrieved_dataset',
          label: `${loc.name}: ${era.points.length} annual ERA5 bins`,
          detail: `Reanalysis archive ${startYear}–${endYear} at ${loc.latitude.toFixed(2)}°, ${loc.longitude.toFixed(2)}°.`,
          source: 'Open-Meteo ERA5 Archive',
        });
      }
    }

    if (validSeries.length === 1) {
      const { loc, points } = validSeries[0];
      candidateCharts.push({
        id: 'open-meteo-climate-trend',
        title: `${loc.name}, ${loc.country}: Annual Mean Temperature (${startYear}–${endYear})`,
        description: `ERA5 historical reanalysis annual mean and max temperature at ${loc.latitude.toFixed(2)}°, ${loc.longitude.toFixed(2)}°.`,
        kind: 'line',
        xKey: 'period',
        xLabel: 'Year',
        yLabel: 'Temperature',
        yUnit: '°C',
        series: [
          { key: 'tempMeanC', label: 'Mean Temp (°C)', color: '#22D3EE', unit: '°C' },
          { key: 'tempMaxC', label: 'Mean Daily Max (°C)', color: '#F59E0B', unit: '°C' },
        ],
        source: 'Open-Meteo ERA5 Archive',
        data: points.map((p) => ({
          period: p.period,
          tempMeanC: p.tempMeanC,
          tempMaxC: p.tempMaxC,
        })),
      });
      if (points.some((p) => p.precipitationMm !== null)) {
        candidateCharts.push({
          id: 'open-meteo-precip-trend',
          title: `${loc.name}, ${loc.country}: Annual Precipitation (${startYear}–${endYear})`,
          description: `ERA5 historical annual total precipitation at ${loc.latitude.toFixed(2)}°, ${loc.longitude.toFixed(2)}°.`,
          kind: 'bar',
          xKey: 'period',
          xLabel: 'Year',
          yLabel: 'Precipitation',
          yUnit: 'mm',
          series: [{ key: 'precipitationMm', label: 'Annual Precip (mm)', color: '#38BDF8', unit: 'mm' }],
          source: 'Open-Meteo ERA5 Archive',
          data: points.map((p) => ({ period: p.period, precipitationMm: p.precipitationMm })),
        });
      }
      tables.push({
        id: `era5-${loc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        title: `${loc.name} Historical ERA5 Climate Dataset (${startYear}–${endYear})`,
        source: 'Open-Meteo ERA5 Archive',
        columns: [
          { key: 'period', label: 'Year' },
          { key: 'tempMeanC', label: 'Mean Temp (°C)' },
          { key: 'tempMaxC', label: 'Max Temp (°C)' },
          { key: 'tempMinC', label: 'Min Temp (°C)' },
          { key: 'precipitationMm', label: 'Precipitation (mm)' },
        ],
        rows: points.map((p) => ({
          period: p.period,
          tempMeanC: p.tempMeanC,
          tempMaxC: p.tempMaxC,
          tempMinC: p.tempMinC,
          precipitationMm: p.precipitationMm,
        })),
      });
    } else if (validSeries.length >= 2) {
      const palette = ['#22D3EE', '#F59E0B', '#10B981', '#A78BFA'];
      const periods = Array.from(
        new Set(validSeries.flatMap((s) => s.points.map((p) => p.period)))
      ).sort();
      const tempRows = periods.map((period) => {
        const row: Record<string, string | number | null> = { period };
        for (const s of validSeries) {
          const match = s.points.find((p) => p.period === period);
          row[s.loc.name.replace(/\s+/g, '_')] = match?.tempMeanC ?? null;
        }
        return row;
      });
      const precipRows = periods.map((period) => {
        const row: Record<string, string | number | null> = { period };
        for (const s of validSeries) {
          const match = s.points.find((p) => p.period === period);
          row[s.loc.name.replace(/\s+/g, '_')] = match?.precipitationMm ?? null;
        }
        return row;
      });
      candidateCharts.push({
        id: 'era5-compare-temp',
        title: `Historical Annual Mean Temperature: ${validSeries.map((s) => s.loc.name).join(' vs ')}`,
        description: `ERA5 historical reanalysis annual mean temperature comparison (${startYear}–${endYear}).`,
        kind: 'line',
        xKey: 'period',
        xLabel: 'Year',
        yLabel: 'Mean Temperature',
        yUnit: '°C',
        series: validSeries.map((s, idx) => ({
          key: s.loc.name.replace(/\s+/g, '_'),
          label: `${s.loc.name} (°C)`,
          color: palette[idx % palette.length],
          unit: '°C',
        })),
        source: 'Open-Meteo ERA5 Archive',
        data: tempRows,
      });
      candidateCharts.push({
        id: 'era5-compare-precip',
        title: `Historical Annual Precipitation: ${validSeries.map((s) => s.loc.name).join(' vs ')}`,
        description: `ERA5 historical reanalysis annual precipitation totals (${startYear}–${endYear}).`,
        kind: 'bar',
        xKey: 'period',
        xLabel: 'Year',
        yLabel: 'Precipitation',
        yUnit: 'mm',
        series: validSeries.map((s, idx) => ({
          key: s.loc.name.replace(/\s+/g, '_'),
          label: `${s.loc.name} (mm)`,
          color: palette[idx % palette.length],
          unit: 'mm',
        })),
        source: 'Open-Meteo ERA5 Archive',
        data: precipRows,
      });
      tables.push({
        id: 'era5-comparison-table',
        title: `Historical Climate Summary (${startYear}–${endYear})`,
        source: 'Open-Meteo ERA5 Archive',
        columns: [
          { key: 'location', label: 'Location' },
          { key: 'coordinates', label: 'Coordinates' },
          { key: 'meanTempC', label: 'Period Mean (°C)' },
          { key: 'latestTempC', label: `Latest (${endYear}) (°C)` },
          { key: 'meanPrecipMm', label: 'Mean Precip (mm/yr)' },
        ],
        rows: weatherResults.map((w) => ({
          location: `${w.location.name}, ${w.location.country}`,
          coordinates: `${w.location.latitude.toFixed(2)}°, ${w.location.longitude.toFixed(2)}°`,
          meanTempC: w.historicalSummary?.meanTempC ?? null,
          latestTempC: w.historicalSummary?.latestMeanTempC ?? null,
          meanPrecipMm: w.historicalSummary?.meanAnnualPrecipMm ?? null,
        })),
      });
    }

    const chartValidation = validateAndFilterCharts(candidateCharts);
    corrections.push(...chartValidation.corrections);

    const status =
      validSeries.length === 0
        ? 'PROVIDER_FAILURE'
        : unresolvedNames.length > 0 || validSeries.length < resolvedTargets.length
        ? 'PARTIAL'
        : 'SUCCESS';

    res.json({
      id: `res-${Date.now()}`,
      query,
      createdAt: new Date().toISOString(),
      status,
      overallStatus:
        status === 'SUCCESS' ? 'complete' : status === 'PARTIAL' ? 'partial' : 'failed',
      intent: queryPlan.plan.intent,
      responseKind: 'climate_dataset',
      executionPlan: queryPlan.plan,
      weatherResults,
      filteredOutCount: 0,
      primaryDiscipline: 'Climate & Environmental Science',
      secondaryDisciplines: [],
      routingRationale: queryPlan.routingRationale,
      searchTermsUsed: resolvedTargets.map((l) => l.name),
      overview:
        validSeries.length > 0
          ? `Historical ERA5 reanalysis dataset (${startYear}–${endYear}) retrieved for ${validSeries
              .map((s) => `${s.loc.name}, ${s.loc.country}`)
              .join(' and ')}. Unrelated scholarly literature and astronomy databases were excluded.`
          : 'Unable to retrieve ERA5 reanalysis data for the requested location(s).',
      mainFindings: weatherResults.map((w) => {
        const h = w.historicalSummary!;
        return `${w.location.name}, ${w.location.country} (${h.startYear}–${h.endYear}): period mean ${
          h.meanTempC ?? '—'
        } °C · mean annual precipitation ${h.meanAnnualPrecipMm ?? '—'} mm/yr · latest year (${
          h.latestYear
        }) ${h.latestMeanTempC ?? '—'} °C.`;
      }),
      scientificExplanations: [],
      numericalEvidence,
      evidenceItems,
      validationReport: buildValidationReport({
        duplicatesRemoved: 0,
        missingValuesDetected: unresolvedNames.length,
        invalidChartsRejected: chartValidation.rejectedCount,
        temporalCoverage: `${startYear}–${endYear}`,
        corrections,
      }),
      charts: chartValidation.validCharts,
      tables,
      papers: [],
      methodology:
        'Aggregated daily ERA5 gridded reanalysis records (modelled climate reconstruction) into annual temperature and precipitation summaries via Open-Meteo Archive API.',
      limitations: [
        'ERA5 is a gridded atmospheric reanalysis dataset (~25 km spatial resolution), not an individual physical rain-gauge station record.',
        ...(unresolvedNames.length > 0
          ? [`Could not resolve requested location(s): ${unresolvedNames.join(', ')}.`]
          : []),
      ],
      relatedQuestions: validSeries.map((s) => `What is the current weather in ${s.loc.name}?`),
      providerStatuses: statuses,
      imageKey: 'earthRadiation',
    } satisfies ResearchResponse);
    return;
  }

  // Step 3C: Numerical Dataset Catalog Path (e.g. NASA Exoplanet Archive or PubChem lookup)
  if (queryPlan.plan.responseKind === 'numerical_dataset') {
    const statuses: ProviderStatus[] = [];
    const candidateCharts: DynamicChartSpec[] = [];
    const tables: ResearchTableSpec[] = [];
    const numericalEvidence: NumericEvidence[] = [];
    const evidenceItems: EvidenceItem[] = [];

    if (queryPlan.activeProviders.nasaExoplanets) {
      const r = await fetchNasaExoplanets({ limit: 60 });
      statuses.push(r.status);
      if (r.exoplanets.length > 0) {
        let convertedSample = false;
        const rows = r.exoplanets.slice(0, 20).map((p) => {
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
                actionTaken: 'Calculated parallel Celsius column (C = K − 273.15) while retaining original Kelvin.',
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
        numericalEvidence.push({
          label: 'Confirmed Exoplanets Sampled',
          value: String(r.exoplanets.length),
          unit: 'planets',
          source: 'NASA Exoplanet Archive',
          kind: 'original_observation',
        });
        candidateCharts.push({
          id: 'nasa-exoplanet-scatter',
          title: 'Confirmed Exoplanets: Orbital Period vs. Radius',
          description: 'Live sample from NASA Exoplanet Archive (Caltech/IPAC TAP pscomppars).',
          kind: 'scatter',
          xKey: 'orbitalPeriodDays',
          xLabel: 'Orbital Period',
          xUnit: 'days',
          yKey: 'radiusEarth',
          yLabel: 'Planet Radius',
          yUnit: 'R⊕',
          series: [{ key: 'radiusEarth', label: 'Planet Radius (R⊕)', color: '#22D3EE', unit: 'R⊕' }],
          source: 'NASA Exoplanet Archive',
          data: r.exoplanets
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
          rows,
        });
        evidenceItems.push({
          id: 'ev-nasa',
          kind: 'original_observation',
          label: `${r.exoplanets.length} confirmed exoplanet records`,
          detail: 'Catalogued parameters returned directly from Caltech/IPAC TAP.',
          source: 'NASA Exoplanet Archive',
        });
      }
    } else if (queryPlan.activeProviders.pubchem) {
      const r = await fetchPubChemCompound(queryPlan.searchQuery);
      statuses.push(r.status);
      if (r.compounds.length > 0) {
        tables.push({
          id: 'pubchem-compounds',
          title: 'Chemical Compound Properties (PubChem)',
          source: 'NCBI PubChem PUG REST',
          columns: [
            { key: 'cid', label: 'CID' },
            { key: 'name', label: 'Compound' },
            { key: 'molecularFormula', label: 'Formula' },
            { key: 'molecularWeight', label: 'Mol. Weight (g/mol)' },
            { key: 'xlogp', label: 'XLogP' },
            { key: 'iupacName', label: 'IUPAC Name' },
          ],
          rows: r.compounds.map((c) => ({
            cid: c.cid,
            name: c.name,
            molecularFormula: c.molecularFormula,
            molecularWeight: c.molecularWeight,
            xlogp: c.xlogp ?? null,
            iupacName: c.iupacName,
          })),
        });
        numericalEvidence.push({
          label: 'Molecular Weight',
          value: String(r.compounds[0].molecularWeight),
          unit: 'g/mol',
          source: 'PubChem PUG REST',
          kind: 'retrieved_dataset',
        });
        evidenceItems.push({
          id: 'ev-pubchem',
          kind: 'retrieved_dataset',
          label: `${r.compounds.length} chemical property record(s)`,
          detail: `Formula ${r.compounds[0].molecularFormula}, weight ${r.compounds[0].molecularWeight} g/mol.`,
          source: 'PubChem PUG REST',
        });
      }
    }

    const chartValidation = validateAndFilterCharts(candidateCharts);
    corrections.push(...chartValidation.corrections);
    const totalRows = tables.reduce((sum, t) => sum + t.rows.length, 0);
    const status = computeUnifiedResearchStatus({
      hasClarification: false,
      totalRecords: totalRows,
      providerStatuses: statuses,
    });

    res.json({
      id: `res-${Date.now()}`,
      query,
      createdAt: new Date().toISOString(),
      status: statuses.length === 0 ? 'UNSUPPORTED' : status,
      overallStatus:
        status === 'SUCCESS'
          ? 'complete'
          : status === 'PARTIAL'
          ? 'partial'
          : status === 'PROVIDER_FAILURE'
          ? 'failed'
          : 'unavailable',
      intent: queryPlan.plan.intent,
      responseKind: 'numerical_dataset',
      executionPlan: queryPlan.plan,
      primaryDiscipline: queryPlan.plan.domain,
      secondaryDisciplines: [],
      routingRationale: queryPlan.routingRationale,
      searchTermsUsed: [queryPlan.searchQuery],
      overview:
        totalRows > 0
          ? `Retrieved ${totalRows} validated dataset record(s) directly from ${queryPlan.plan.selectedProviders.join(', ')}. Unrelated scholarly literature and weather providers were excluded.`
          : 'No matching catalog records were returned by the selected scientific provider.',
      mainFindings:
        totalRows > 0
          ? [`Loaded ${totalRows} records from ${queryPlan.plan.domain} catalog provider.`]
          : [],
      scientificExplanations: [],
      numericalEvidence,
      evidenceItems,
      validationReport: buildValidationReport({
        duplicatesRemoved: 0,
        missingValuesDetected: 0,
        invalidChartsRejected: chartValidation.rejectedCount,
        corrections,
      }),
      charts: chartValidation.validCharts,
      tables,
      papers: [],
      methodology: `Direct structured catalog retrieval from ${queryPlan.plan.selectedProviders.join(', ')}.`,
      limitations: ['Catalog snapshot reflects the live sample returned by the upstream API.'],
      relatedQuestions: [],
      providerStatuses: statuses,
      imageKey: queryPlan.plan.domain.includes('Astronomy') ? 'jwstNebula' : 'nexus',
    } satisfies ResearchResponse);
    return;
  }

  // Step 3D: Scholarly Research Execution Path (with strict relevance filtering!)
  const { classification } = await classifyIntentWithGemini(query);
  const primaryDiscipline = classification?.primaryDiscipline || heuristic.primaryDiscipline;
  const secondaryDisciplines =
    classification?.secondaryDisciplines ?? heuristic.secondaryDisciplines;
  const routingRationale = classification?.routingRationale || queryPlan.routingRationale;
  const searchQuery = (classification?.searchQuery || queryPlan.searchQuery || query).trim();

  // Strictly intersect with Settings allowlist AND planner intent — never force-enable unrelated providers!
  const allow = (key: keyof NonNullable<typeof userProviders>) =>
    userProviders ? userProviders[key] !== false : true;

  const initialRouting = {
    openalex: queryPlan.activeProviders.openalex && allow('openalex'),
    pubmed: (classification?.usePubMed ?? queryPlan.activeProviders.pubmed) && allow('pubmed'),
    europePmc: queryPlan.activeProviders.europePmc && allow('europe_pmc'),
    crossref: queryPlan.activeProviders.crossref && allow('crossref'),
    arxiv: (classification?.useArxiv ?? queryPlan.activeProviders.arxiv) && allow('arxiv'),
    nasaExoplanets:
      (classification?.useNasaExoplanets ?? queryPlan.activeProviders.nasaExoplanets) &&
      allow('nasa_exoplanets'),
    openMeteo:
      (classification?.useOpenMeteo ?? queryPlan.activeProviders.openMeteo) &&
      allow('open_meteo'),
    pubchem: queryPlan.activeProviders.pubchem && allow('pubchem'),
    uniprot: queryPlan.activeProviders.uniprot && allow('uniprot'),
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

  let resolvedClimateLoc: WeatherResultLocation | null = null;
  if (active.openMeteo) {
    for (const locName of queryPlan.extractedLocations.slice(0, 1)) {
      const r = await resolveTargetLocation(locName);
      if (r.location) {
        resolvedClimateLoc = r.location;
        break;
      }
    }
  }
  const usedBaselineStationFallback = !resolvedClimateLoc && active.openMeteo;
  const effectiveClimateCoords = resolvedClimateLoc
    ? {
        label: `${resolvedClimateLoc.name}, ${resolvedClimateLoc.country}`,
        lat: resolvedClimateLoc.latitude,
        lon: resolvedClimateLoc.longitude,
      }
    : {
        label: 'Mauna Loa, Hawaii (Global Reference Baseline — not city-specific)',
        lat: 19.5362,
        lon: -155.5763,
      };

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
        latitude: effectiveClimateCoords.lat,
        longitude: effectiveClimateCoords.lon,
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

  // Deduplicate THEN apply strict relevance filtering so unrelated hits never pollute results!
  const { unique: dedupedAll, duplicatesRemoved, missingAbstracts, temporalCoverage } =
    deduplicatePapers(rawPapers);

  const relevanceFiltered = filterRelevantPapers(query, dedupedAll);
  const dedupedPapers = relevanceFiltered.relevant;
  const filteredOutCount = relevanceFiltered.rejectedCount;

  if (duplicatesRemoved > 0) {
    corrections.push({
      id: 'dedup-papers',
      category: 'data_quality',
      severity: 'corrected',
      detected: `Identified ${duplicatesRemoved} duplicate scholarly record(s) across overlapping repositories.`,
      actionTaken: 'Deduplicated by DOI and normalized title while preserving primary source provenance.',
      originalValue: `${rawPapers.length} raw`,
      correctedValue: `${dedupedAll.length} unique`,
    });
  }
  if (filteredOutCount > 0) {
    corrections.push({
      id: 'relevance-filter-papers',
      category: 'data_quality',
      severity: 'corrected',
      detected: `${filteredOutCount} retrieved scholarly record(s) did not match the query subject keywords.`,
      actionTaken: 'Excluded off-topic records before generating findings, metrics, and charts.',
      originalValue: `${dedupedAll.length} unique`,
      correctedValue: `${dedupedPapers.length} relevant`,
    });
  }

  const candidateCharts: DynamicChartSpec[] = [];
  const tables: ResearchTableSpec[] = [];
  const numericalEvidence: NumericEvidence[] = [];
  const evidenceItems: EvidenceItem[] = [];

  if (openAlexTotal > 0 && dedupedPapers.some((p) => p.source === 'OpenAlex')) {
    numericalEvidence.push({
      label: 'OpenAlex Indexed Matches',
      value: openAlexTotal.toLocaleString(),
      unit: 'works',
      source: 'OpenAlex',
      kind: 'retrieved_dataset',
    });
  }
  if (pubMedTotal > 0 && dedupedPapers.some((p) => p.source === 'PubMed')) {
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
      label: 'Highest Cited Relevant Paper',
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

  if (dedupedPapers.length > 0) {
    evidenceItems.push({
      id: 'ev-lit',
      kind: 'scholarly_finding',
      label: `${dedupedPapers.length} relevance-verified scholarly records`,
      detail: `Retrieved across ${Array.from(new Set(dedupedPapers.map((p) => p.source))).join(', ')}${
        temporalCoverage ? ` (${temporalCoverage})` : ''
      }${filteredOutCount > 0 ? `; excluded ${filteredOutCount} off-topic hit(s)` : ''}.`,
      source: 'Open Scholarly Repositories',
    });
  }

  // Literature publication timeline bar chart (only from RELEVANT papers!)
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
      title: 'Publication Timeline of Relevant Literature',
      description:
        'Publication years of the relevance-verified peer-reviewed works and preprints matching this query.',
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

  if (meteoData && (meteoData as { points: unknown[] }).points.length > 0) {
    const pts = (meteoData as Awaited<ReturnType<typeof fetchOpenMeteoClimate>>).points;
    const valid = pts.filter((p) => p.tempMeanC !== null);
    if (valid.length >= 5) {
      const latest = valid[valid.length - 1];
      numericalEvidence.push({
        label: `${effectiveClimateCoords.label.split(',')[0]} Mean (${latest.period})`,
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
            'Broad global/ocean research query did not name a specific city; single-point ERA5 queries cannot compute a true global mean.',
          actionTaken:
            'Explicitly labelled Mauna Loa reference baseline observatory context (not a global average).',
        });
      }
      candidateCharts.unshift({
        id: 'open-meteo-climate-trend',
        title: `${effectiveClimateCoords.label}: Annual Mean Temperature`,
        description: usedBaselineStationFallback
          ? `Single-point ERA5 reference baseline at ${effectiveClimateCoords.lat.toFixed(2)}°, ${effectiveClimateCoords.lon.toFixed(2)}° (explicit baseline context, not a global average).`
          : `Historical ERA5 reanalysis annual mean temperature at ${effectiveClimateCoords.lat.toFixed(2)}°, ${effectiveClimateCoords.lon.toFixed(2)}°.`,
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
          ? `Single-point ERA5 reanalysis series at ${effectiveClimateCoords.label} (illustrative baseline context).`
          : `ERA5 gridded reanalysis series for ${effectiveClimateCoords.label}.`,
        source: 'Open-Meteo ERA5',
      });
    }
  }

  const chartValidation = validateAndFilterCharts(candidateCharts);
  corrections.push(...chartValidation.corrections);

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

  // Exclude unconfigured optional Gemini synthesis from degrading required-provider status
  const requiredStatuses = statuses.filter(
    (s) => !(s.provider === 'gemini_synthesis' && s.status === 'unavailable')
  );

  const unifiedStatus = computeUnifiedResearchStatus({
    hasClarification: false,
    totalRecords,
    providerStatuses: requiredStatuses.length > 0 ? requiredStatuses : statuses,
  });

  const overallStatus =
    unifiedStatus === 'SUCCESS'
      ? 'complete'
      : unifiedStatus === 'PARTIAL'
      ? 'partial'
      : unifiedStatus === 'PROVIDER_FAILURE'
      ? 'failed'
      : 'unavailable';

  const selectedProviders = (Object.entries(active) as Array<[string, boolean]>)
    .filter(([, on]) => on)
    .map(([k]) =>
      k === 'europePmc'
        ? 'europe_pmc'
        : k === 'nasaExoplanets'
        ? 'nasa_exoplanets'
        : k === 'openMeteo'
        ? 'open_meteo'
        : k
    ) as ResearchResponse['executionPlan'] extends { selectedProviders: infer T } ? T : never;

  const responsePayload: ResearchResponse = {
    id: `res-${Date.now()}`,
    query,
    createdAt: new Date().toISOString(),
    status: unifiedStatus,
    overallStatus,
    intent: 'scholarly_research',
    responseKind: 'scholarly',
    executionPlan: {
      ...queryPlan.plan,
      domain: primaryDiscipline,
      selectedProviders,
    },
    filteredOutCount,
    primaryDiscipline,
    secondaryDisciplines,
    routingRationale,
    searchTermsUsed: [searchQuery],
    overview:
      totalRecords === 0 && filteredOutCount > 0
        ? `Upstream scholarly providers responded, but all ${filteredOutCount} returned record(s) failed subject-relevance checks for "${query}". No irrelevant papers or unrelated datasets were shown.`
        : narrative.overview,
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

app.get('/api/climate/climatology', async (req: Request, res: Response) => {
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
    const result = await fetchNasaPowerClimatology(lat, lon);
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'NASA POWER climatology request failed.',
    });
  }
});

app.get('/api/climate/terrain', async (req: Request, res: Response) => {
  const latRaw = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
  const lonRaw = typeof req.query.lon === 'string' ? req.query.lon.trim() : '';
  const radiusRaw = typeof req.query.radiusDeg === 'string' ? Number(req.query.radiusDeg) : 0.5;
  const lat = latRaw === '' ? Number.NaN : Number(latRaw);
  const lon = lonRaw === '' ? Number.NaN : Number(lonRaw);
  const radiusDeg = Number.isFinite(radiusRaw) ? Math.max(0.1, Math.min(2.0, radiusRaw)) : 0.5;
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
    const result = await fetchSurroundingTerrain(lat, lon, radiusDeg);
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Terrain elevation grid request failed.',
    });
  }
});

app.post('/api/climate/explain', async (req: Request, res: Response) => {
  const parsed = ClimateExplainRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid climate explanation payload.',
      details: parsed.error.issues.slice(0, 5),
    });
    return;
  }
  try {
    const result = await generateClimateExplanation(parsed.data);
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Climate explanation generation failed.',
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

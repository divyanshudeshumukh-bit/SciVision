import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { isGeminiConfigured } from './gemini.ts';
import type {
  ClimateExplanationResponse,
  ClimateGraphExplanation,
} from './types.ts';

export const ClimateExplainRequestSchema = z.object({
  location: z.object({
    name: z.string().min(1).max(160),
    country: z.string().max(120).optional().default(''),
    admin1: z.string().max(120).optional(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    elevation: z.number().nullable().optional().default(null),
    timezone: z.string().max(100).optional().default('UTC'),
    kind: z.enum(['city', 'region', 'landmark', 'coordinates']).optional(),
  }),
  current: z
    .object({
      validTime: z.string(),
      temperature2mC: z.number().nullable(),
      apparentTemperatureC: z.number().nullable().optional(),
      dewPoint2mC: z.number().nullable().optional(),
      relativeHumidityPct: z.number().nullable(),
      surfacePressureHpa: z.number().nullable().optional(),
      pressureMslHpa: z.number().nullable().optional(),
      windSpeedKmh: z.number().nullable(),
      windDirectionDeg: z.number().nullable().optional(),
      cloudCoverPct: z.number().nullable(),
      precipitationMm: z.number().nullable(),
    })
    .nullable()
    .optional()
    .default(null),
  climatology: z
    .object({
      periodRange: z.string(),
      sources: z.array(z.string()),
      annual: z.object({
        tempMeanC: z.number().nullable(),
        tempMaxC: z.number().nullable(),
        tempMinC: z.number().nullable(),
        annualPrecipMm: z.number().nullable(),
        humidityPct: z.number().nullable(),
        windSpeedKmh: z.number().nullable(),
        solarIrradianceKwhM2Day: z.number().nullable(),
        seasonalAmplitudeC: z.number().nullable(),
      }),
      monthly: z.array(
        z.object({
          month: z.string(),
          monthIndex: z.number(),
          tempMeanC: z.number().nullable(),
          tempMaxC: z.number().nullable(),
          tempMinC: z.number().nullable(),
          precipMmDay: z.number().nullable(),
          precipMmMonth: z.number().nullable(),
          humidityPct: z.number().nullable(),
          windSpeedKmh: z.number().nullable(),
          solarIrradianceKwhM2Day: z.number().nullable(),
        })
      ),
      seasonal: z.array(
        z.object({
          season: z.enum(['DJF', 'MAM', 'JJA', 'SON']),
          label: z.string(),
          meanTempC: z.number().nullable(),
          totalPrecipMm: z.number().nullable(),
          meanHumidityPct: z.number().nullable(),
          meanWindKmh: z.number().nullable(),
          meanSolarKwhM2Day: z.number().nullable(),
        })
      ),
    })
    .nullable()
    .optional()
    .default(null),
  era5Summary: z
    .object({
      startYear: z.number(),
      endYear: z.number(),
      pointCount: z.number(),
      meanTempC: z.number().nullable(),
      firstPeriodMeanTempC: z.number().nullable().optional(),
      lastPeriodMeanTempC: z.number().nullable().optional(),
      tempDeltaC: z.number().nullable().optional(),
      meanAnnualPrecipMm: z.number().nullable().optional(),
      warmestPeriod: z.string().nullable().optional(),
      warmestTempC: z.number().nullable().optional(),
      coolestPeriod: z.string().nullable().optional(),
      coolestTempC: z.number().nullable().optional(),
    })
    .nullable()
    .optional()
    .default(null),
  terrain: z
    .object({
      centerElevationM: z.number().nullable(),
      minElevationM: z.number().nullable(),
      maxElevationM: z.number().nullable(),
      reliefM: z.number().nullable(),
      radiusDeg: z.number(),
    })
    .nullable()
    .optional()
    .default(null),
  activeCharts: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        source: z.string(),
      })
    )
    .optional()
    .default([]),
});

export type ClimateExplainRequest = z.infer<typeof ClimateExplainRequestSchema>;

const GeminiExplanationSchema = z.object({
  locationOverview: z.string().min(1),
  climateOverview: z.string().min(1),
  howItWorks: z.array(
    z.object({
      heading: z.string(),
      content: z.string(),
    })
  ),
  interestingFacts: z.array(z.string()),
  graphExplanations: z.array(
    z.object({
      graphId: z.string(),
      title: z.string(),
      whatIsMeasured: z.string(),
      pattern: z.string(),
      whyItMatters: z.string(),
      limitation: z.string(),
    })
  ),
  limitations: z.array(z.string()),
});

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function fmt(val: number | null | undefined, digits = 1): string {
  return typeof val === 'number' && Number.isFinite(val) ? val.toFixed(digits) : 'unavailable';
}

function describeLatitudeZone(lat: number): {
  band: string;
  radiationNote: string;
  circulationNote: string;
} {
  const absLat = Math.abs(lat);
  const hemi = lat >= 0 ? 'Northern' : 'Southern';
  if (absLat >= 66.5) {
    return {
      band: `${hemi} Polar / Arctic-Antarctic Zone (${absLat.toFixed(2)}°)`,
      radiationNote:
        'Extreme seasonal sunlight variation creates polar day around summer solstice and prolonged low-angle or absent sunlight in winter.',
      circulationNote:
        'Cold polar air masses and strong snow/ice albedo keep annual temperatures low and amplify seasonal surface cooling.',
    };
  }
  if (absLat >= 55) {
    return {
      band: `${hemi} Subpolar / High-Latitude Boreal Belt (${absLat.toFixed(2)}°)`,
      radiationNote:
        'Steep seasonal shifts in day length and solar angle produce sharp contrasts between short bright summers and long low-sun winters.',
      circulationNote:
        'Continental interiors at these latitudes experience intense radiative cooling in winter and rapid warming in summer when far from ocean moderation.',
    };
  }
  if (absLat >= 35) {
    return {
      band: `${hemi} Mid-Latitude Temperate Zone (${absLat.toFixed(2)}°)`,
      radiationNote:
        'Distinct four-season solar geometry drives noticeable swings in daytime heating between winter and summer.',
      circulationNote:
        'Prevailing westerly winds, migrating high/low pressure systems, and frontal cyclones shape variable day-to-day weather.',
    };
  }
  if (absLat >= 20) {
    return {
      band: `${hemi} Subtropical Zone (${absLat.toFixed(2)}°)`,
      radiationNote:
        'High solar angles sustain strong year-round incoming radiation, tempered during summer if monsoon clouds or coastal air arrive.',
      circulationNote:
        'Descending air from the Hadley cell subtropical ridge fosters arid deserts in continental interiors and seasonal monsoons along warm coastal rims.',
    };
  }
  return {
    band: `Tropical / Equatorial Belt (${absLat.toFixed(2)}°)`,
    radiationNote:
      'Near-overhead sun throughout the year maintains consistently high incoming solar energy with small seasonal temperature swings.',
    circulationNote:
      'Seasonal migration of the Intertropical Convergence Zone (ITCZ) and moisture-bearing trade or monsoon winds control wet and dry cycles.',
  };
}

function findExtremes<T extends { month: string }>(
  list: T[],
  getValue: (item: T) => number | null
): { max: { month: string; value: number } | null; min: { month: string; value: number } | null } {
  let max: { month: string; value: number } | null = null;
  let min: { month: string; value: number } | null = null;
  for (const item of list) {
    const v = getValue(item);
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (!max || v > max.value) max = { month: item.month, value: v };
    if (!min || v < min.value) min = { month: item.month, value: v };
  }
  return { max, min };
}

export function buildDataGroundedClimateExplanation(
  input: ClimateExplainRequest,
  reasonMessage?: string
): ClimateExplanationResponse {
  const { location, current, climatology, era5Summary, terrain, activeCharts } = input;
  const latStr = `${Math.abs(location.latitude).toFixed(2)}°${location.latitude >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(location.longitude).toFixed(2)}°${location.longitude >= 0 ? 'E' : 'W'}`;
  const fullName = [location.name, location.admin1, location.country]
    .filter((x, i, arr) => Boolean(x) && arr.indexOf(x) === i)
    .join(', ');
  const zone = describeLatitudeZone(location.latitude);

  const elevM = terrain?.centerElevationM ?? location.elevation;
  const reliefM = terrain?.reliefM ?? null;

  const locationOverviewParts = [
    `${fullName} is located at ${latStr}, ${lonStr} inside the ${zone.band} (time zone: ${location.timezone}).`,
  ];
  if (elevM !== null && Number.isFinite(elevM)) {
    locationOverviewParts.push(
      `The sampled digital elevation at this point is approximately ${Math.round(elevM)} m above sea level` +
        (reliefM !== null && Number.isFinite(reliefM)
          ? `, with surrounding terrain spanning roughly ${Math.round(terrain!.minElevationM ?? elevM)} m to ${Math.round(terrain!.maxElevationM ?? elevM)} m (${Math.round(reliefM)} m relief across a ±${terrain!.radiusDeg.toFixed(2)}° grid).`
          : '.')
    );
  } else {
    locationOverviewParts.push(
      'Surface elevation data was not returned for this query point.'
    );
  }

  const climateOverviewParts: string[] = [];
  if (current) {
    climateOverviewParts.push(
      `Current model estimate (valid ${current.validTime}) shows ${fmt(current.temperature2mC)}°C air temperature, ${fmt(current.relativeHumidityPct, 0)}% relative humidity, ${fmt(current.windSpeedKmh)} km/h wind speed, ${fmt(current.cloudCoverPct, 0)}% cloud cover, and ${fmt(current.precipitationMm, 2)} mm precipitation.`
    );
  }

  const tempExtremes = climatology
    ? findExtremes(climatology.monthly, (m) => m.tempMeanC)
    : { max: null, min: null };
  const precipExtremes = climatology
    ? findExtremes(climatology.monthly, (m) => m.precipMmMonth)
    : { max: null, min: null };
  const solarExtremes = climatology
    ? findExtremes(climatology.monthly, (m) => m.solarIrradianceKwhM2Day)
    : { max: null, min: null };

  if (climatology) {
    climateOverviewParts.push(
      `Over the ${climatology.periodRange} NASA POWER baseline (MERRA-2 reanalysis), annual mean temperature is ${fmt(climatology.annual.tempMeanC)}°C` +
        (tempExtremes.min && tempExtremes.max
          ? `, ranging from ${fmt(tempExtremes.min.value)}°C in ${tempExtremes.min.month} to ${fmt(tempExtremes.max.value)}°C in ${tempExtremes.max.month} (seasonal amplitude ${fmt(climatology.annual.seasonalAmplitudeC)}°C).`
          : '.')
    );
    if (climatology.annual.annualPrecipMm !== null) {
      const aridityLabel =
        climatology.annual.annualPrecipMm < 250
          ? 'arid (low total rainfall)'
          : climatology.annual.annualPrecipMm < 500
          ? 'semi-arid'
          : climatology.annual.annualPrecipMm < 1200
          ? 'moderate precipitation'
          : 'high annual precipitation';
      climateOverviewParts.push(
        `Estimated mean annual precipitation totals ${Math.round(climatology.annual.annualPrecipMm)} mm/yr (${aridityLabel})` +
          (precipExtremes.max && precipExtremes.min
            ? `, peaking in ${precipExtremes.max.month} (${Math.round(precipExtremes.max.value)} mm) and lowest in ${precipExtremes.min.month} (${Math.round(precipExtremes.min.value)} mm).`
            : '.')
      );
    }
  }

  if (era5Summary && era5Summary.meanTempC !== null) {
    climateOverviewParts.push(
      `The selected Open-Meteo ERA5 historical record (${era5Summary.startYear}–${era5Summary.endYear}, ${era5Summary.pointCount} periods) averages ${fmt(era5Summary.meanTempC)}°C` +
        (typeof era5Summary.tempDeltaC === 'number'
          ? `, with a shift of ${era5Summary.tempDeltaC >= 0 ? '+' : ''}${era5Summary.tempDeltaC.toFixed(2)}°C between the earliest and most recent comparison windows.`
          : '.')
    );
  }

  const howItWorks: Array<{ heading: string; content: string }> = [
    {
      heading: 'Solar Geometry & Latitude',
      content:
        zone.radiationNote +
        (solarExtremes.min && solarExtremes.max
          ? ` NASA POWER measures surface shortwave irradiance varying from ${solarExtremes.min.value.toFixed(2)} kWh/m²/day (${solarExtremes.min.month}) to ${solarExtremes.max.value.toFixed(2)} kWh/m²/day (${solarExtremes.max.month}).`
          : ''),
    },
    {
      heading: 'Atmospheric Circulation & Moisture',
      content:
        zone.circulationNote +
        (climatology?.annual.humidityPct != null
          ? ` Annual mean relative humidity averages ${fmt(climatology.annual.humidityPct, 0)}% with mean 10 m wind speed around ${fmt(climatology.annual.windSpeedKmh)} km/h.`
          : ''),
    },
  ];

  if (elevM !== null && Number.isFinite(elevM)) {
    const lapseApproxC = ((elevM / 1000) * 6.5).toFixed(1);
    howItWorks.push({
      heading: 'Elevation & Terrain Control',
      content:
        elevM >= 1000
          ? `Because air cools roughly 6.5°C per 1,000 m of ascent (standard environmental lapse rate), an elevation of ${Math.round(elevM)} m lowers temperatures by roughly ~${lapseApproxC}°C relative to nearby sea-level air.` +
            (reliefM !== null && reliefM > 500
              ? ` Steep surrounding relief (${Math.round(reliefM)} m) also steers winds and promotes orographic cloud formation on windward slopes.`
              : '')
          : `At ~${Math.round(elevM)} m elevation, altitude cooling is modest (~${lapseApproxC}°C vs sea level), so latitude, distance from oceans, cloudiness, and regional winds dominate local temperature variability.`,
    });
  }

  const interestingFacts: string[] = [];
  if (climatology?.annual.seasonalAmplitudeC != null) {
    const amp = climatology.annual.seasonalAmplitudeC;
    if (amp >= 35) {
      interestingFacts.push(
        `Strong continentality: the monthly mean temperature shifts by ${amp.toFixed(1)}°C between the coldest and warmest months (${tempExtremes.min?.month} to ${tempExtremes.max?.month}) — typical of interior landmasses lacking ocean heat storage.`
      );
    } else if (amp <= 6) {
      interestingFacts.push(
        `Thermal stability: monthly mean temperatures stay within ${amp.toFixed(1)}°C across the entire year, showing strong tropical or maritime buffering.`
      );
    } else {
      interestingFacts.push(
        `Moderate seasonal swing: mean monthly temperatures span ${amp.toFixed(1)}°C between ${tempExtremes.min?.month ?? 'winter'} and ${tempExtremes.max?.month ?? 'summer'}.`
      );
    }
  }
  if (precipExtremes.max && precipExtremes.min && precipExtremes.min.value >= 0) {
    const ratio =
      precipExtremes.min.value > 0.5
        ? precipExtremes.max.value / precipExtremes.min.value
        : null;
    if (ratio && ratio >= 6) {
      interestingFacts.push(
        `Pronounced wet/dry seasonality: ${precipExtremes.max.month} delivers ${ratio.toFixed(1)}× more rainfall (~${Math.round(precipExtremes.max.value)} mm) than ${precipExtremes.min.month} (~${Math.round(precipExtremes.min.value)} mm).`
      );
    } else if (climatology?.annual.annualPrecipMm != null && climatology.annual.annualPrecipMm < 150) {
      interestingFacts.push(
        `Low moisture budget: the entire year averages only ~${Math.round(climatology.annual.annualPrecipMm)} mm of precipitation, leaving the air dry and allowing wide day-to-night temperature swings.`
      );
    }
  }
  if (solarExtremes.max && solarExtremes.min && solarExtremes.min.value > 0) {
    const solarRatio = solarExtremes.max.value / solarExtremes.min.value;
    interestingFacts.push(
      `Sunlight ratio: the brightest month (${solarExtremes.max.month}, ${solarExtremes.max.value.toFixed(2)} kWh/m²/day) receives ${solarRatio.toFixed(1)}× the surface solar energy of the dimmest month (${solarExtremes.min.month}, ${solarExtremes.min.value.toFixed(2)} kWh/m²/day).`
    );
  }
  if (reliefM !== null && reliefM >= 1000) {
    interestingFacts.push(
      `Dramatic local topography: elevation varies by ${Math.round(reliefM)} m within ±${terrain!.radiusDeg.toFixed(2)}° of this pin, meaning nearby valleys and ridges experience substantially different microclimates.`
    );
  }
  if (era5Summary?.warmestPeriod && era5Summary.coolestPeriod) {
    interestingFacts.push(
      `Within the displayed ${era5Summary.startYear}–${era5Summary.endYear} ERA5 slice, ${era5Summary.warmestPeriod} was warmest (${fmt(era5Summary.warmestTempC)}°C) and ${era5Summary.coolestPeriod} was coolest (${fmt(era5Summary.coolestTempC)}°C).`
    );
  }
  if (interestingFacts.length === 0) {
    interestingFacts.push(
      'Select or wait for climatology and historical ERA5 datasets to compute location-specific seasonal contrasts and extremes.'
    );
  }

  const graphExplanations: ClimateGraphExplanation[] = [];
  if (current || activeCharts.some((c) => c.id.includes('live') || c.id.includes('hourly'))) {
    graphExplanations.push({
      graphId: 'hourly-forecast',
      title: '48-Hour Model Forecast Charts',
      whatIsMeasured:
        'Near-term modeled air temperature (°C), relative humidity (%), wind speed (km/h), cloud cover (%), and hourly precipitation (mm).',
      pattern:
        'Shows the short-term diurnal cycle (daytime heating vs nighttime cooling) and any approaching cloud or rainfall bands over the next 48 hours.',
      whyItMatters:
        'Separates short-term weather fluctuations from multi-decade climate averages.',
      limitation:
        'Values are Numerical Weather Prediction (NWP) model grid estimates rather than a physical thermometer reading.',
    });
  }
  if (climatology) {
    graphExplanations.push({
      graphId: 'climatology-monthly',
      title: '25-Year Monthly Climatology (NASA POWER)',
      whatIsMeasured:
        'Average monthly mean/max/min temperature, rainfall (mm/month), relative humidity, and surface shortwave solar radiation (kWh/m²/day).',
      pattern:
        tempExtremes.min && tempExtremes.max
          ? `Temperatures cycle from ${fmt(tempExtremes.min.value)}°C (${tempExtremes.min.month}) to ${fmt(tempExtremes.max.value)}°C (${tempExtremes.max.month}), while precipitation peaks in ${precipExtremes.max?.month ?? 'its wettest month'}.`
          : 'Captures the smooth baseline seasonal cycle across 2001–2025.',
      whyItMatters:
        'Defines what counts as “normal” climate for each month so individual weather events can be viewed in context.',
      limitation:
        'Based on MERRA-2 reanalysis (~0.5° × 0.625° grid cells), smoothing out urban heat islands and narrow mountain valleys.',
    });
  }
  if (era5Summary && era5Summary.pointCount > 0) {
    graphExplanations.push({
      graphId: 'era5-historical',
      title: 'Historical ERA5 Temperature & Precipitation Series',
      whatIsMeasured:
        `Aggregated historical reanalysis observations from ${era5Summary.startYear} to ${era5Summary.endYear}.`,
      pattern:
        typeof era5Summary.tempDeltaC === 'number'
          ? `Comparison between the early and recent slices indicates a temperature difference of ${era5Summary.tempDeltaC >= 0 ? '+' : ''}${era5Summary.tempDeltaC.toFixed(2)}°C (mean ${fmt(era5Summary.meanTempC)}°C).`
          : `Average temperature across the selected range is ${fmt(era5Summary.meanTempC)}°C.`,
      whyItMatters:
        'Allows visual inspection of year-to-year variability, wet/dry streaks, and multi-decade warming or cooling shifts.',
      limitation:
        'ERA5 reanalysis blends satellite/station observations with a physics model; short window comparisons reflect internal variability as well as long-term trends.',
    });
  }

  const limitations = [
    'Live readings from Open-Meteo are gridded NWP model estimates (~15-min model timing), not direct local weather-station measurements.',
    'NASA POWER climatology uses MERRA-2 reanalysis grid averages (2001–2025), which can smooth sharp mountain ridges, valleys, and dense coastal or urban microclimates.',
    'Open-Meteo ERA5 historical archives represent gridded atmospheric reanalysis; individual years can differ from nearby rain gauges or thermometers.',
    'RainViewer radar reflectivity only covers areas where national weather radar networks publish open feeds.',
    reasonMessage
      ? `Note: Live Gemini AI commentary is currently inactive (${reasonMessage}). This explanation was generated deterministically from the retrieved numerical datasets and standard atmospheric physics.`
      : 'This explanation was generated deterministically from the retrieved numerical datasets and standard atmospheric physics.',
  ];

  return {
    mode: 'data_grounded_scientific',
    modelLabel: 'Data-Grounded Scientific Summary (Deterministic)',
    locationOverview: locationOverviewParts.join(' '),
    climateOverview: climateOverviewParts.join(' ') || 'Climate datasets are still loading for this location.',
    howItWorks,
    interestingFacts,
    graphExplanations,
    limitations,
    generatedAt: new Date().toISOString(),
    status: {
      provider: 'gemini_synthesis',
      label: 'Climate AI Explanation',
      status: isGeminiConfigured() ? 'partial' : 'unavailable',
      recordCount: graphExplanations.length + interestingFacts.length,
      message: reasonMessage ?? 'GEMINI_API_KEY not configured — using data-grounded scientific summary.',
    },
  };
}

export async function generateClimateExplanation(
  input: ClimateExplainRequest
): Promise<ClimateExplanationResponse> {
  if (!isGeminiConfigured()) {
    return buildDataGroundedClimateExplanation(
      input,
      'GEMINI_API_KEY is not configured on the server'
    );
  }

  const ai = getClient();
  if (!ai) {
    return buildDataGroundedClimateExplanation(
      input,
      'GEMINI_API_KEY is not configured on the server'
    );
  }

  const start = Date.now();
  const compactPayload = {
    location: input.location,
    currentModelEstimate: input.current,
    climatologySummary: input.climatology
      ? {
          periodRange: input.climatology.periodRange,
          annual: input.climatology.annual,
          seasonal: input.climatology.seasonal,
          monthly: input.climatology.monthly,
        }
      : null,
    era5Summary: input.era5Summary,
    terrainSummary: input.terrain,
    activeCharts: input.activeCharts,
  };

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: [
        'You are a careful scientific climate educator writing for students and curious researchers in SciVision.',
        'STRICT GROUNDING RULES:',
        '- Every single number, month, temperature, precipitation figure, elevation, solar irradiance value, and date range you cite MUST come directly from the provided JSON evidence.',
        '- NEVER invent historical records, world rankings, station names, or missing statistics.',
        '- Clearly distinguish live NWP model estimates, NASA POWER MERRA-2 25-year climatology, and Open-Meteo ERA5 historical reanalysis.',
        '- Explain physical mechanisms simply (latitude/solar angle, continentality, elevation lapse rate, Hadley circulation, monsoon/rain shadow, ocean buffering).',
        '- Keep tone clear, engaging, scientifically accurate, and free of hype.',
      ].join('\n'),
      input: `Explain the climate of this location and the active graphs using ONLY the retrieved evidence below:\n${JSON.stringify(compactPayload)}`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            locationOverview: { type: 'string' },
            climateOverview: { type: 'string' },
            howItWorks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  heading: { type: 'string' },
                  content: { type: 'string' },
                },
                required: ['heading', 'content'],
              },
            },
            interestingFacts: { type: 'array', items: { type: 'string' } },
            graphExplanations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  graphId: { type: 'string' },
                  title: { type: 'string' },
                  whatIsMeasured: { type: 'string' },
                  pattern: { type: 'string' },
                  whyItMatters: { type: 'string' },
                  limitation: { type: 'string' },
                },
                required: [
                  'graphId',
                  'title',
                  'whatIsMeasured',
                  'pattern',
                  'whyItMatters',
                  'limitation',
                ],
              },
            },
            limitations: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'locationOverview',
            'climateOverview',
            'howItWorks',
            'interestingFacts',
            'graphExplanations',
            'limitations',
          ],
        },
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return buildDataGroundedClimateExplanation(input, 'Gemini returned an empty response');
    }

    const parsed = GeminiExplanationSchema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      return buildDataGroundedClimateExplanation(
        input,
        'Gemini output did not match the expected JSON schema'
      );
    }

    return {
      mode: 'ai_gemini',
      modelLabel: 'Gemini AI (Grounded in Retrieved Data)',
      locationOverview: parsed.data.locationOverview,
      climateOverview: parsed.data.climateOverview,
      howItWorks: parsed.data.howItWorks,
      interestingFacts: parsed.data.interestingFacts,
      graphExplanations: parsed.data.graphExplanations,
      limitations: parsed.data.limitations,
      generatedAt: new Date().toISOString(),
      status: {
        provider: 'gemini_synthesis',
        label: 'Gemini Climate Explanation',
        status: 'complete',
        recordCount:
          parsed.data.graphExplanations.length + parsed.data.interestingFacts.length,
        latencyMs: Date.now() - start,
        message: 'Generated with Gemini strictly grounded in live climate datasets.',
      },
    };
  } catch (err) {
    return buildDataGroundedClimateExplanation(
      input,
      err instanceof Error ? err.message : 'Gemini request failed'
    );
  }
}

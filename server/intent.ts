import type {
  ClarificationPrompt,
  ExecutionPlan,
  GeoLocationResult,
  ProviderName,
  QueryIntent,
  ResponseKind,
  ScientificPaper,
  WeatherResultLocation,
} from './types.ts';

export const ALL_DATA_PROVIDERS: ProviderName[] = [
  'openalex',
  'pubmed',
  'europe_pmc',
  'crossref',
  'arxiv',
  'nasa_exoplanets',
  'open_meteo',
  'pubchem',
  'uniprot',
];

export interface ProviderAllowlist {
  openalex?: boolean;
  pubmed?: boolean;
  europe_pmc?: boolean;
  crossref?: boolean;
  arxiv?: boolean;
  nasa_exoplanets?: boolean;
  open_meteo?: boolean;
  pubchem?: boolean;
  uniprot?: boolean;
}

export interface ResearchQueryPlan {
  plan: ExecutionPlan;
  normalizedQuery: string;
  extractedLocations: string[];
  requestedVariables: string[];
  timeRange?: { startYear: number; endYear: number };
  needsLocationInput: boolean;
  clarification?: ClarificationPrompt;
  activeProviders: {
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
  routingRationale: string;
  searchQuery: string;
}

/**
 * Unambiguous city/region spelling corrections and common alternate names.
 */
const CITY_ALIASES: Record<string, string> = {
  deli: 'Delhi',
  dehli: 'Delhi',
  delli: 'Delhi',
  'new delli': 'New Delhi',
  'new dehli': 'New Delhi',
  bombay: 'Mumbai',
  mubai: 'Mumbai',
  mumbay: 'Mumbai',
  poona: 'Pune',
  puna: 'Pune',
  bengaluru: 'Bengaluru',
  banglore: 'Bengaluru',
  bangalore: 'Bengaluru',
  calcutta: 'Kolkata',
  kolkatta: 'Kolkata',
  madras: 'Chennai',
  chenai: 'Chennai',
  hyderbad: 'Hyderabad',
  tokoyo: 'Tokyo',
  tokio: 'Tokyo',
  londn: 'London',
  lodnon: 'London',
  singapor: 'Singapore',
  singapoor: 'Singapore',
  parris: 'Paris',
  berln: 'Berlin',
  sidney: 'Sydney',
  bejing: 'Beijing',
  peking: 'Beijing',
  nyc: 'New York',
  'new york city': 'New York',
  sf: 'San Francisco',
  la: 'Los Angeles',
};

/**
 * Known unambiguous preset coordinates for fast, offline-safe unit testing and fallback
 * only when geocoding is unavailable or matches one of these named places.
 * NEVER used as a fallback for an unrecognized or missing location!
 */
export const KNOWN_PLACE_PRESETS: Array<{
  terms: string[];
  location: WeatherResultLocation;
}> = [
  {
    terms: ['new delhi', 'delhi'],
    location: {
      name: 'New Delhi',
      region: 'Delhi',
      country: 'India',
      latitude: 28.6139,
      longitude: 77.209,
      timezone: 'Asia/Kolkata',
      elevation: 216,
    },
  },
  {
    terms: ['mumbai', 'bombay'],
    location: {
      name: 'Mumbai',
      region: 'Maharashtra',
      country: 'India',
      latitude: 19.076,
      longitude: 72.8777,
      timezone: 'Asia/Kolkata',
      elevation: 14,
    },
  },
  {
    terms: ['pune'],
    location: {
      name: 'Pune',
      region: 'Maharashtra',
      country: 'India',
      latitude: 18.5204,
      longitude: 73.8567,
      timezone: 'Asia/Kolkata',
      elevation: 560,
    },
  },
  {
    terms: ['bengaluru', 'bangalore'],
    location: {
      name: 'Bengaluru',
      region: 'Karnataka',
      country: 'India',
      latitude: 12.9716,
      longitude: 77.5946,
      timezone: 'Asia/Kolkata',
      elevation: 920,
    },
  },
  {
    terms: ['kolkata', 'calcutta'],
    location: {
      name: 'Kolkata',
      region: 'West Bengal',
      country: 'India',
      latitude: 22.5726,
      longitude: 88.3639,
      timezone: 'Asia/Kolkata',
      elevation: 9,
    },
  },
  {
    terms: ['chennai', 'madras'],
    location: {
      name: 'Chennai',
      region: 'Tamil Nadu',
      country: 'India',
      latitude: 13.0827,
      longitude: 80.2707,
      timezone: 'Asia/Kolkata',
      elevation: 6,
    },
  },
  {
    terms: ['hyderabad'],
    location: {
      name: 'Hyderabad',
      region: 'Telangana',
      country: 'India',
      latitude: 17.385,
      longitude: 78.4867,
      timezone: 'Asia/Kolkata',
      elevation: 542,
    },
  },
  {
    terms: ['singapore'],
    location: {
      name: 'Singapore',
      country: 'Singapore',
      latitude: 1.3521,
      longitude: 103.8198,
      timezone: 'Asia/Singapore',
      elevation: 15,
    },
  },
  {
    terms: ['london'],
    location: {
      name: 'London',
      region: 'England',
      country: 'United Kingdom',
      latitude: 51.5072,
      longitude: -0.1276,
      timezone: 'Europe/London',
      elevation: 11,
    },
  },
  {
    terms: ['tokyo'],
    location: {
      name: 'Tokyo',
      region: 'Tokyo',
      country: 'Japan',
      latitude: 35.6762,
      longitude: 139.6503,
      timezone: 'Asia/Tokyo',
      elevation: 40,
    },
  },
  {
    terms: ['paris'],
    location: {
      name: 'Paris',
      region: 'Île-de-France',
      country: 'France',
      latitude: 48.8566,
      longitude: 2.3522,
      timezone: 'Europe/Paris',
      elevation: 35,
    },
  },
  {
    terms: ['berlin'],
    location: {
      name: 'Berlin',
      region: 'Berlin',
      country: 'Germany',
      latitude: 52.52,
      longitude: 13.405,
      timezone: 'Europe/Berlin',
      elevation: 34,
    },
  },
  {
    terms: ['beijing'],
    location: {
      name: 'Beijing',
      region: 'Beijing',
      country: 'China',
      latitude: 39.9042,
      longitude: 116.4074,
      timezone: 'Asia/Shanghai',
      elevation: 43,
    },
  },
  {
    terms: ['sydney'],
    location: {
      name: 'Sydney',
      region: 'New South Wales',
      country: 'Australia',
      latitude: -33.8688,
      longitude: 151.2093,
      timezone: 'Australia/Sydney',
      elevation: 19,
    },
  },
  {
    terms: ['new york'],
    location: {
      name: 'New York',
      region: 'New York',
      country: 'United States',
      latitude: 40.7128,
      longitude: -74.006,
      timezone: 'America/New_York',
      elevation: 10,
    },
  },
  {
    terms: ['san francisco'],
    location: {
      name: 'San Francisco',
      region: 'California',
      country: 'United States',
      latitude: 37.7749,
      longitude: -122.4194,
      timezone: 'America/Los_Angeles',
      elevation: 16,
    },
  },
  {
    terms: ['los angeles'],
    location: {
      name: 'Los Angeles',
      region: 'California',
      country: 'United States',
      latitude: 34.0522,
      longitude: -118.2437,
      timezone: 'America/Los_Angeles',
      elevation: 89,
    },
  },
  {
    terms: ['california'],
    location: {
      name: 'California (Central Valley)',
      region: 'California',
      country: 'United States',
      latitude: 36.7783,
      longitude: -119.4179,
      timezone: 'America/Los_Angeles',
      elevation: 90,
    },
  },
  {
    terms: ['geneva'],
    location: {
      name: 'Geneva',
      region: 'Geneva',
      country: 'Switzerland',
      latitude: 46.2044,
      longitude: 6.1432,
      timezone: 'Europe/Zurich',
      elevation: 375,
    },
  },
  {
    terms: ['svalbard'],
    location: {
      name: 'Svalbard (Longyearbyen)',
      region: 'Svalbard',
      country: 'Norway',
      latitude: 78.2232,
      longitude: 15.6267,
      timezone: 'Arctic/Longyearbyen',
      elevation: 28,
    },
  },
  {
    terms: ['cape grim', 'tasmania'],
    location: {
      name: 'Cape Grim',
      region: 'Tasmania',
      country: 'Australia',
      latitude: -40.683,
      longitude: 144.689,
      timezone: 'Australia/Hobart',
      elevation: 94,
    },
  },
  {
    terms: ['mauna loa'],
    location: {
      name: 'Mauna Loa',
      region: 'Hawaii',
      country: 'United States',
      latitude: 19.5362,
      longitude: -155.5763,
      timezone: 'Pacific/Honolulu',
      elevation: 3397,
    },
  },
];

/**
 * Known ambiguous city names that require country/state clarification when supplied alone.
 */
const AMBIGUOUS_CITY_OPTIONS: Record<
  string,
  Array<{ label: string; value: string; queryHint: string }>
> = {
  springfield: [
    { label: 'Springfield, Illinois, USA', value: 'springfield_il', queryHint: 'Springfield, Illinois, USA' },
    { label: 'Springfield, Missouri, USA', value: 'springfield_mo', queryHint: 'Springfield, Missouri, USA' },
    { label: 'Springfield, Massachusetts, USA', value: 'springfield_ma', queryHint: 'Springfield, Massachusetts, USA' },
  ],
  portland: [
    { label: 'Portland, Oregon, USA', value: 'portland_or', queryHint: 'Portland, Oregon, USA' },
    { label: 'Portland, Maine, USA', value: 'portland_me', queryHint: 'Portland, Maine, USA' },
  ],
  cambridge: [
    { label: 'Cambridge, United Kingdom', value: 'cambridge_uk', queryHint: 'Cambridge, UK' },
    { label: 'Cambridge, Massachusetts, USA', value: 'cambridge_ma', queryHint: 'Cambridge, Massachusetts, USA' },
  ],
  richmond: [
    { label: 'Richmond, Virginia, USA', value: 'richmond_va', queryHint: 'Richmond, Virginia, USA' },
    { label: 'Richmond, British Columbia, Canada', value: 'richmond_bc', queryHint: 'Richmond, BC, Canada' },
  ],
  victoria: [
    { label: 'Victoria, British Columbia, Canada', value: 'victoria_bc', queryHint: 'Victoria, BC, Canada' },
    { label: 'Victoria, Seychelles', value: 'victoria_sc', queryHint: 'Victoria, Seychelles' },
  ],
  alexandria: [
    { label: 'Alexandria, Egypt', value: 'alexandria_eg', queryHint: 'Alexandria, Egypt' },
    { label: 'Alexandria, Virginia, USA', value: 'alexandria_va', queryHint: 'Alexandria, Virginia, USA' },
  ],
};

/**
 * Normalizes informal weather/science phrasing, contractions, abbreviations, and common typos.
 */
export function normalizeNaturalQuery(raw: string): string {
  let s = raw
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/\bwhat's\b/gi, 'what is')
    .replace(/\bwhats\b/gi, 'what is')
    .replace(/\bhow's\b/gi, 'how is')
    .replace(/\bhows\b/gi, 'how is')
    .replace(/\btoday's\b/gi, 'todays')
    .replace(/\btemp\b/gi, 'temperature')
    .replace(/\btemps\b/gi, 'temperatures')
    .replace(/\btemprature\b/gi, 'temperature')
    .replace(/\btemparature\b/gi, 'temperature')
    .replace(/\btemperatre\b/gi, 'temperature')
    .replace(/\btempurature\b/gi, 'temperature')
    .replace(/\bwether\b/gi, 'weather')
    .replace(/\bweathr\b/gi, 'weather')
    .replace(/\bwthr\b/gi, 'weather')
    .replace(/\bhumdity\b/gi, 'humidity')
    .replace(/\bhumidty\b/gi, 'humidity')
    .replace(/\bhumid\b/gi, 'humidity')
    .replace(/\brainfal\b/gi, 'rainfall')
    .replace(/\bprecip\b/gi, 'precipitation')
    .replace(/\bprecepitation\b/gi, 'precipitation')
    .replace(/\bforcast\b/gi, 'forecast')
    .replace(/\bfcst\b/gi, 'forecast')
    .replace(/\bcliamte\b/gi, 'climate')
    .replace(/\bclimte\b/gi, 'climate')
    .replace(/\benviroment\b/gi, 'environment')
    .replace(/\bexoplanets?\b/gi, (m) => m.toLowerCase());

  // Clean trailing punctuation for easier extraction (kept separately in original query)
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function canonicalizePlaceName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^(?:the\s+)/i, '')
    .replace(/\s+(?:right now|currently|today|tonight|tomorrow|yesterday|now|this week|next week|please|like|forecast|weather|temperature|rainfall|humidity|climate)$/i, '')
    .replace(/[?.!,;:]+$/g, '')
    .trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (CITY_ALIASES[lower]) return CITY_ALIASES[lower];
  return cleaned
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

const STOP_PLACE_WORDS = new Set([
  'the',
  'a',
  'an',
  'my',
  'this',
  'here',
  'area',
  'city',
  'region',
  'town',
  'place',
  'local',
  'today',
  'todays',
  'tonight',
  'tomorrow',
  'now',
  'currently',
  'right now',
  'general',
  'earth',
  'world',
  'global',
  'future',
  'winter',
  'summer',
  'monsoon',
  'rain',
  'rainfall',
  'weather',
  'temperature',
  'temperatures',
  'climate',
  'humidity',
  'wind',
  'cloud',
  'clouds',
  'forecast',
  'morning',
  'evening',
  'afternoon',
  'night',
  'week',
  'month',
  'year',
  'years',
  'past',
  'last',
  'next',
  'history',
  'historical',
  'research',
  'papers',
  'study',
  'studies',
  'data',
  'science',
]);

/**
 * Extracts one or more candidate geographic locations from a natural-language weather/climate query.
 */
export function extractLocationsFromQuery(rawQuery: string): string[] {
  const norm = normalizeNaturalQuery(rawQuery);
  const found: string[] = [];
  const pushUnique = (candidate: string) => {
    const c = canonicalizePlaceName(candidate);
    if (!c || c.length < 2) return;
    const lc = c.toLowerCase();
    if (STOP_PLACE_WORDS.has(lc)) return;
    if (/^\d{4}$/.test(lc)) return;
    if (!found.some((f) => f.toLowerCase() === lc)) {
      found.push(c);
    }
  };

  // 1. Explicit coordinate pair (lat, lon)
  const coordMatch = rawQuery.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return [`${lat.toFixed(4)}, ${lon.toFixed(4)}`];
    }
  }

  // 2. Strip trailing temporal clauses to isolate place phrases cleanly
  const cleaned = norm
    .replace(/[?.!]+$/g, '')
    .replace(
      /\b(from\s+\d{4}\s*(?:to|-|–)\s*\d{4}|since\s+\d{4}|in\s+\d{4}|over\s+the\s+(?:past|last)\s+\d+\s+years?|for\s+the\s+next\s+\d+\s+(?:days?|hours?)|right\s+now|currently|today|tonight|tomorrow|this\s+week|next\s+week)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  // 3. Compare pattern: "between X and Y", "in X and Y", "for X vs Y"
  const compareMatch = cleaned.match(
    /\b(?:between|in|for|of|at)\s+([a-zA-Z\s,.-]+?)\s+(?:and|vs\.?|versus|compared\s+(?:to|with))\s+([a-zA-Z\s,.-]+)$/i
  );
  if (compareMatch) {
    pushUnique(compareMatch[1]);
    pushUnique(compareMatch[2]);
    if (found.length > 0) return found;
  }

  // 4. Prepositional pattern: "in/at/for/of/near <Location>"
  const prepRegex =
    /\b(?:in|at|for|near|around)\s+([a-zA-Z][a-zA-Z\s,.'-]{1,48})(?=\s+(?:right now|currently|today|tonight|tomorrow|now|this week|next|since|from|over|during|in\s+\d{4})|$)/i;
  const prepMatch = cleaned.match(prepRegex);
  if (prepMatch) {
    const rawPlace = prepMatch[1].trim();
    // Handle comma-delimited "Springfield, IL" or "Delhi and Mumbai"
    if (/\s+(?:and|vs\.?|versus)\s+/i.test(rawPlace)) {
      for (const part of rawPlace.split(/\s+(?:and|vs\.?|versus)\s+/i)) {
        pushUnique(part);
      }
    } else {
      pushUnique(rawPlace);
    }
    if (found.length > 0) return found;
  }

  // 5. Leading or trailing bare location pattern: "Delhi weather", "Mumbai temperature", "weather Tokyo"
  const leadMatch = cleaned.match(
    /^([a-zA-Z][a-zA-Z\s'-]{1,28}?)\s+(?:weather|temperature|temperatures|rainfall|rain|humidity|wind|cloud\s*cover|forecast|climate)\b/i
  );
  if (leadMatch) {
    const candidate = leadMatch[1]
      .replace(/^(?:what is|how is|show|check|get|give me|tell me|current|todays|today|local)\s+/i, '')
      .trim();
    pushUnique(candidate);
    if (found.length > 0) return found;
  }

  const trailMatch = cleaned.match(
    /\b(?:weather|temperature|temperatures|rainfall|rain|humidity|wind|cloud\s*cover|forecast|climate)\s+([a-zA-Z][a-zA-Z\s'-]{1,28})$/i
  );
  if (trailMatch) {
    pushUnique(trailMatch[1]);
    if (found.length > 0) return found;
  }

  // 6. Direct scan for known cities / aliases (handles typos like "deli", "mubai", "tokoyo")
  const lcCleaned = cleaned.toLowerCase();
  for (const [alias, canonical] of Object.entries(CITY_ALIASES)) {
    const re = new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (re.test(lcCleaned)) pushUnique(canonical);
  }
  for (const preset of KNOWN_PLACE_PRESETS) {
    for (const term of preset.terms) {
      const re = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i');
      if (re.test(lcCleaned)) pushUnique(preset.location.name);
    }
  }

  return found;
}

/**
 * Matches a preset location only if the extracted query place actually refers to it.
 */
export function matchKnownPresetLocation(placeName: string): WeatherResultLocation | null {
  const canonical = canonicalizePlaceName(placeName).toLowerCase();
  if (!canonical) return null;
  for (const preset of KNOWN_PLACE_PRESETS) {
    if (
      preset.location.name.toLowerCase() === canonical ||
      preset.terms.some((t) => t === canonical)
    ) {
      return { ...preset.location, matchedFrom: placeName };
    }
  }
  return null;
}

/**
 * Checks if a single bare place string is a known ambiguous city name lacking country/state.
 */
export function getAmbiguousCityPrompt(
  placeName: string,
  originalQuery: string
): ClarificationPrompt | null {
  const clean = placeName.trim().toLowerCase();
  // Already qualified with country/state? ("Springfield, IL")
  if (clean.includes(',')) return null;
  const options = AMBIGUOUS_CITY_OPTIONS[clean];
  if (!options) return null;
  return {
    missingField: 'location',
    reason: `"${placeName}" matches multiple cities in different regions/countries.`,
    question: `Which "${placeName}" did you mean?`,
    options: options.map((opt) => ({
      label: opt.label,
      value: opt.value,
      refinedQuery: originalQuery.replace(
        new RegExp(`\\b${placeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'),
        opt.queryHint
      ),
    })),
  };
}

/**
 * Picks the best matching geocoding result, or flags ambiguity if two different countries
 * share a top name with comparable population.
 */
export function selectBestGeocodedLocation(
  requestedName: string,
  results: GeoLocationResult[]
): {
  selected: WeatherResultLocation | null;
  ambiguousOptions?: GeoLocationResult[];
} {
  if (!results.length) return { selected: null };
  const reqLower = requestedName.toLowerCase();
  const hasQualifier = reqLower.includes(',');

  // Check if user specified a qualifier like "Springfield, Illinois" or "Cambridge, UK"
  if (hasQualifier) {
    const parts = reqLower.split(',').map((p) => p.trim()).filter(Boolean);
    const cityPart = parts[0];
    const qualifierParts = parts.slice(1);
    const qualified = results.find(
      (r) =>
        r.name.toLowerCase().includes(cityPart) &&
        qualifierParts.every(
          (q) =>
            r.country.toLowerCase().includes(q) ||
            r.countryCode.toLowerCase() === q ||
            (r.admin1 ?? '').toLowerCase().includes(q)
        )
    );
    if (qualified) {
      return {
        selected: {
          name: qualified.name,
          region: qualified.admin1,
          country: qualified.country,
          latitude: qualified.latitude,
          longitude: qualified.longitude,
          timezone: qualified.timezone,
          elevation: qualified.elevation,
          matchedFrom: requestedName,
        },
      };
    }
  }

  // Sort by exact name match, then population descending
  const sorted = [...results].sort((a, b) => {
    const aExact = a.name.toLowerCase() === reqLower ? 1 : 0;
    const bExact = b.name.toLowerCase() === reqLower ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return (b.population ?? 0) - (a.population ?? 0);
  });

  const top = sorted[0];
  const second = sorted[1];

  // If the name is in our known unambiguous presets (e.g., Delhi, Mumbai, Pune, London, Tokyo),
  // prefer the preset-country match if present instead of falsely flagging ambiguity.
  const preset = matchKnownPresetLocation(requestedName);
  if (preset && !hasQualifier) {
    const matchingCountry = sorted.find(
      (r) => r.country.toLowerCase() === preset.country.toLowerCase()
    );
    if (matchingCountry) {
      return {
        selected: {
          name: matchingCountry.name,
          region: matchingCountry.admin1,
          country: matchingCountry.country,
          latitude: matchingCountry.latitude,
          longitude: matchingCountry.longitude,
          timezone: matchingCountry.timezone,
          elevation: matchingCountry.elevation,
          matchedFrom: requestedName,
        },
      };
    }
  }

  // Flag genuine ambiguity when two distinct countries match with similar prominence
  if (
    !hasQualifier &&
    second &&
    top.name.toLowerCase() === second.name.toLowerCase() &&
    top.countryCode !== second.countryCode &&
    (top.population ?? 0) > 0 &&
    (second.population ?? 0) > 0 &&
    (second.population ?? 0) / (top.population ?? 1) > 0.55
  ) {
    return {
      selected: null,
      ambiguousOptions: sorted.slice(0, 4),
    };
  }

  return {
    selected: {
      name: top.name,
      region: top.admin1,
      country: top.country,
      latitude: top.latitude,
      longitude: top.longitude,
      timezone: top.timezone,
      elevation: top.elevation,
      matchedFrom: requestedName,
    },
  };
}

function detectRequestedWeatherVariables(norm: string): string[] {
  const vars: string[] = [];
  if (/\b(temperature|temperatures|how hot|how cold|how warm)\b/i.test(norm)) vars.push('temperature');
  if (/\b(humidity|dew point|moisture|muggy)\b/i.test(norm)) vars.push('humidity');
  if (/\b(rain|raining|rainy|rainfall|precipitation|showers|drizzle|monsoon|storm)\b/i.test(norm)) vars.push('precipitation');
  if (/\b(wind|windy|breeze|gust|gusts)\b/i.test(norm)) vars.push('wind');
  if (/\b(cloud|cloudy|clouds|cloud cover|overcast|sunny|clear)\b/i.test(norm)) vars.push('cloud_cover');
  if (/\b(pressure|barometric)\b/i.test(norm)) vars.push('pressure');
  if (/\b(forecast|tomorrow|tonight|next\s+\d+|this week|outlook|will it rain)\b/i.test(norm)) vars.push('forecast');
  if (vars.length === 0) vars.push('temperature', 'humidity', 'wind', 'cloud_cover', 'precipitation');
  return vars;
}

function extractHistoricalYearRange(norm: string): { startYear: number; endYear: number } | undefined {
  const maxYear = new Date().getFullYear() - 1;
  const span = norm.match(/\b(19\d{2}|20\d{2})\s*(?:to|through|-|–)\s*(19\d{2}|20\d{2})\b/i);
  if (span) {
    const startYear = Math.max(1940, Math.min(Number(span[1]), maxYear));
    const endYear = Math.max(startYear, Math.min(Number(span[2]), maxYear));
    return { startYear, endYear };
  }
  const since = norm.match(/\bsince\s+(19\d{2}|20\d{2})\b/i);
  if (since) {
    const startYear = Math.max(1940, Math.min(Number(since[1]), maxYear));
    return { startYear, endYear: maxYear };
  }
  const pastN = norm.match(/\b(?:past|last)\s+(\d{1,2})\s+years?\b/i);
  if (pastN) {
    const n = Math.max(2, Math.min(Number(pastN[1]), 60));
    return { startYear: Math.max(1940, maxYear - n + 1), endYear: maxYear };
  }
  return undefined;
}

/**
 * Primary relevance-first query planner.
 * Treats `allowedProviders` strictly as an opt-out allowlist from Settings —
 * NEVER as a force-enable switch!
 */
export function buildResearchQueryPlan(
  rawQuery: string,
  allowedProviders: ProviderAllowlist | undefined,
  heuristicFallback: {
    primaryDiscipline: string;
    secondaryDisciplines: string[];
    routingRationale: string;
    searchTerms: string[];
    usePubMed: boolean;
    useEuropePmc: boolean;
    useCrossref: boolean;
    useArxiv: boolean;
    useNasaExoplanets: boolean;
    useOpenMeteo: boolean;
    usePubChem: boolean;
    useUniProt: boolean;
  }
): ResearchQueryPlan {
  const norm = normalizeNaturalQuery(rawQuery);
  const qLower = norm.toLowerCase();

  // Scrub non-weather temperature qualifiers so physics/materials/astro/bio never trigger weather
  const scrubbedForWeather = qLower
    .replace(
      /\b(high|low|room|critical|curie|neel|transition|body|color|colour|effective|equilibrium|melting|boiling|sintering|annealing|debye|fermi|kelvin|core|stellar|surface|plasma|ocean|sea\s*surface|marine|global|planetary)[- ]temperatures?\b/gi,
      ' '
    )
    .replace(/\bsolar\s+cells?\b/gi, ' ');

  const isClearlyScholarly =
    /\b(research papers?|find papers?|scientific papers?|academic papers?|journal|literature review|peer[- ]reviewed|publications?|citations?|doi|abstracts?|study|studies|mechanism|mechanisms|hypothesis|synthesis|review of|explain|how do|how does|why do|why does|relationship between|impact of|effect of|effects of|role of|recent developments?|advances in|gene editing|crispr|protein|enzyme|superconduct|quantum|perovskite|bandgap|finite element|stress analysis|synaptic|hippocampal|antimicrobial|efflux pump|synthetic biology|biofuel|biodiversity|extremophil)\b/i.test(
      qLower
    );

  const isDatasetExoplanets =
    /\b(exoplanet|exoplanets|kepler|trappist|k2-18|confirmed planets?)\b/i.test(qLower) &&
    /\b(show|list|catalog|catalogue|discoveries|data|dataset|table|compare|confirmed|latest|recent|chart|plot)\b/i.test(
      qLower
    ) &&
    !/\b(papers?|literature|journal|citations?|explain\s+how)\b/i.test(qLower);

  const isDatasetPubChem =
    /\b(molecular weight|molecular formula|iupac|pubchem|xlogp|chemical properties)\b/i.test(
      qLower
    ) &&
    !/\b(papers?|literature|review)\b/i.test(qLower);

  const hasWeatherSignal =
    /\b(weather|temperature|temperatures|raining|rainy|rain|rainfall|snowing|snow|humidity|dew point|wind|windy|gusts?|cloud cover|cloudy|overcast|precipitation|showers|drizzle|forecast|how hot|how cold|how warm|feels like|climate like|whats the climate|what is the climate)\b/i.test(
      scrubbedForWeather
    );

  const hasHistoricalClimateSignal =
    /\b(historical|archive|era5|long[- ]term|climate trend|rainfall trend|rain trend|precipitation trend|temperature trend|annual temperature|annual rainfall|annual precipitation|past \d+ years?|last \d+ years?|since \d{4}|decade|decades|19\d{2}\s*(?:to|through|-|–)\s*(?:19|20)\d{2}|climate change|climate data)\b/i.test(
      scrubbedForWeather
    );

  const hasComparisonSignal =
    /\b(compare|comparison|versus|vs\.?|difference between)\b/i.test(qLower);

  const hasForecastSignal =
    /\b(forecast|tomorrow|tonight|next\s+\d+\s*(?:hours?|days?)|this week|next week|will it rain|going to rain|outlook)\b/i.test(
      scrubbedForWeather
    );

  const hasCurrentSignal =
    /\b(current|currently|right now|now|today|todays|live|is it raining|is it cloudy|is it sunny)\b/i.test(
      scrubbedForWeather
    );

  const hasGlobalClimateContext =
    /\b(global|world|earth|planetary|ocean|marine|biodiversity|co2|greenhouse|albedo|radiative|el nino|enso)\b/i.test(
      qLower
    );

  const allow = (key: keyof ProviderAllowlist): boolean =>
    allowedProviders ? allowedProviders[key] !== false : true;

  const extractedLocations = extractLocationsFromQuery(rawQuery);
  const requestedVariables = detectRequestedWeatherVariables(scrubbedForWeather);
  const timeRange = extractHistoricalYearRange(norm);

  const isWeatherOrClimateQuery =
    !isClearlyScholarly &&
    (hasWeatherSignal || hasHistoricalClimateSignal) &&
    !hasGlobalClimateContext;

  // Special case: "Compare historical climate in Delhi and Mumbai" has "climate" + "historical"
  if (isWeatherOrClimateQuery) {
    let intent: QueryIntent = 'current_weather';
    let responseKind: ResponseKind = 'weather';
    let timeScope: ExecutionPlan['timeScope'] = 'current';
    let evidenceType: ExecutionPlan['evidenceType'] = 'live_model_weather';

    if (hasComparisonSignal && hasHistoricalClimateSignal) {
      intent = 'climate_comparison';
      responseKind = 'climate_dataset';
      timeScope = 'historical';
      evidenceType = 'reanalysis_timeseries';
    } else if (hasHistoricalClimateSignal || timeRange) {
      intent = hasComparisonSignal ? 'climate_comparison' : 'historical_climate';
      responseKind = 'climate_dataset';
      timeScope = 'historical';
      evidenceType = 'reanalysis_timeseries';
    } else if (hasForecastSignal && !hasCurrentSignal) {
      intent = 'weather_forecast';
      responseKind = 'weather';
      timeScope = 'forecast';
      evidenceType = 'live_model_weather';
    } else if (hasComparisonSignal && extractedLocations.length >= 2) {
      // e.g. "Compare rainfall in Delhi and Mumbai." — current + 48h model comparison
      intent = 'current_weather';
      responseKind = 'weather';
      timeScope = hasForecastSignal ? 'forecast' : 'current';
      evidenceType = 'live_model_weather';
    } else {
      intent = 'current_weather';
      responseKind = 'weather';
      timeScope = hasForecastSignal ? 'forecast' : 'current';
      evidenceType = 'live_model_weather';
    }

    const openMeteoAllowed = allow('open_meteo');
    const activeProviders = {
      openalex: false,
      pubmed: false,
      europePmc: false,
      crossref: false,
      arxiv: false,
      nasaExoplanets: false,
      openMeteo: openMeteoAllowed,
      pubchem: false,
      uniprot: false,
    };

    const selectedProviders: ProviderName[] = openMeteoAllowed ? ['open_meteo'] : [];
    const excludedProviders = ALL_DATA_PROVIDERS.filter((p) => !selectedProviders.includes(p));

    // Check for missing location
    if (extractedLocations.length === 0) {
      return {
        plan: {
          intent,
          responseKind: 'clarification',
          domain: 'Climate & Meteorology',
          requestedInfo: requestedVariables,
          locations: [],
          timeScope,
          evidenceType,
          selectedProviders: [],
          excludedProviders: ALL_DATA_PROVIDERS,
        },
        normalizedQuery: norm,
        extractedLocations: [],
        requestedVariables,
        timeRange,
        needsLocationInput: true,
        clarification: {
          missingField: 'location',
          reason:
            'A weather or local climate request requires a specific city, region, or coordinates.',
          question: 'Which location should SciVision retrieve weather or climate data for?',
          options: [
            { label: 'New Delhi, India', value: 'delhi', queryHint: 'New Delhi' },
            { label: 'Mumbai, India', value: 'mumbai', queryHint: 'Mumbai' },
            { label: 'Pune, India', value: 'pune', queryHint: 'Pune' },
            { label: 'London, UK', value: 'london', queryHint: 'London' },
            { label: 'Tokyo, Japan', value: 'tokyo', queryHint: 'Tokyo' },
          ].map((o) => ({
            label: o.label,
            value: o.value,
            refinedQuery: `${rawQuery.replace(/[?.!]+$/, '')} in ${o.queryHint}`,
          })),
        },
        activeProviders: {
          ...activeProviders,
          openMeteo: false,
        },
        routingRationale:
          'Recognized weather/climate intent missing a geographic location. Requested clarification instead of substituting a default observatory.',
        searchQuery: rawQuery.trim(),
      };
    }

    // Check for known ambiguous single city names (e.g., "Springfield", "Portland", "Cambridge")
    for (const loc of extractedLocations) {
      const amb = getAmbiguousCityPrompt(loc, rawQuery);
      if (amb) {
        return {
          plan: {
            intent,
            responseKind: 'clarification',
            domain: 'Climate & Meteorology',
            requestedInfo: requestedVariables,
            locations: extractedLocations,
            timeScope,
            evidenceType,
            selectedProviders: [],
            excludedProviders: ALL_DATA_PROVIDERS,
          },
          normalizedQuery: norm,
          extractedLocations,
          requestedVariables,
          timeRange,
          needsLocationInput: true,
          clarification: amb,
          activeProviders: {
            ...activeProviders,
            openMeteo: false,
          },
          routingRationale: `Ambiguous location "${loc}" requires country or state disambiguation before calling Open-Meteo.`,
          searchQuery: rawQuery.trim(),
        };
      }
    }

    return {
      plan: {
        intent,
        responseKind,
        domain: 'Climate & Meteorology',
        requestedInfo: requestedVariables,
        locations: extractedLocations,
        timeScope,
        evidenceType,
        selectedProviders,
        excludedProviders,
      },
      normalizedQuery: norm,
      extractedLocations,
      requestedVariables,
      timeRange,
      needsLocationInput: false,
      activeProviders,
      routingRationale:
        responseKind === 'weather'
          ? `Classified as ${intent.replace(/_/g, ' ')} for ${extractedLocations.join(' & ')}. Routed exclusively to Open-Meteo live model forecast; excluded scholarly literature and unrelated science databases.`
          : `Classified as ${intent.replace(/_/g, ' ')} for ${extractedLocations.join(' & ')}. Routed exclusively to Open-Meteo ERA5 historical reanalysis; excluded unrelated scholarly and astronomy databases.`,
      searchQuery: extractedLocations.join(', '),
    };
  }

  // Numerical dataset catalog path (e.g., "Show exoplanet discoveries.")
  if (isDatasetExoplanets) {
    const activeProviders = {
      openalex: false,
      pubmed: false,
      europePmc: false,
      crossref: false,
      arxiv: false,
      nasaExoplanets: allow('nasa_exoplanets'),
      openMeteo: false,
      pubchem: false,
      uniprot: false,
    };
    const selectedProviders: ProviderName[] = activeProviders.nasaExoplanets
      ? ['nasa_exoplanets']
      : [];
    return {
      plan: {
        intent: 'numerical_dataset',
        responseKind: 'numerical_dataset',
        domain: 'Astronomy & Space Science',
        requestedInfo: ['exoplanet_parameters', 'discovery_method', 'radius', 'orbital_period'],
        locations: [],
        timeScope: 'unspecified',
        evidenceType: 'catalog_dataset',
        selectedProviders,
        excludedProviders: ALL_DATA_PROVIDERS.filter((p) => !selectedProviders.includes(p)),
      },
      normalizedQuery: norm,
      extractedLocations: [],
      requestedVariables: ['orbitalPeriodDays', 'radiusEarth', 'equilibriumTempK'],
      needsLocationInput: false,
      activeProviders,
      routingRationale:
        'Classified as an astronomical catalog dataset query. Routed exclusively to NASA Exoplanet Archive TAP.',
      searchQuery: rawQuery.trim(),
    };
  }

  if (isDatasetPubChem) {
    const activeProviders = {
      openalex: false,
      pubmed: false,
      europePmc: false,
      crossref: false,
      arxiv: false,
      nasaExoplanets: false,
      openMeteo: false,
      pubchem: allow('pubchem'),
      uniprot: false,
    };
    const selectedProviders: ProviderName[] = activeProviders.pubchem ? ['pubchem'] : [];
    return {
      plan: {
        intent: 'numerical_dataset',
        responseKind: 'numerical_dataset',
        domain: 'Chemistry',
        requestedInfo: ['molecular_formula', 'molecular_weight', 'iupac_name'],
        locations: [],
        timeScope: 'unspecified',
        evidenceType: 'catalog_dataset',
        selectedProviders,
        excludedProviders: ALL_DATA_PROVIDERS.filter((p) => !selectedProviders.includes(p)),
      },
      normalizedQuery: norm,
      extractedLocations: [],
      requestedVariables: ['molecularFormula', 'molecularWeight', 'xlogp'],
      needsLocationInput: false,
      activeProviders,
      routingRationale:
        'Classified as a chemical property lookup. Routed exclusively to PubChem PUG REST.',
      searchQuery: heuristicFallback.searchTerms[0] || rawQuery.trim(),
    };
  }

  // Scholarly research path — strictly gate providers by heuristic need AND Settings allowlist
  const isLife =
    heuristicFallback.primaryDiscipline.includes('Biology') ||
    heuristicFallback.primaryDiscipline.includes('Genetics') ||
    heuristicFallback.primaryDiscipline.includes('Neuroscience') ||
    heuristicFallback.primaryDiscipline.includes('Microbiology');

  const activeProviders = {
    openalex: allow('openalex'),
    pubmed: heuristicFallback.usePubMed && allow('pubmed'),
    europePmc: heuristicFallback.useEuropePmc && allow('europe_pmc'),
    crossref:
      (heuristicFallback.useCrossref ||
        (!isLife && heuristicFallback.primaryDiscipline === 'Interdisciplinary Science')) &&
      allow('crossref'),
    arxiv: heuristicFallback.useArxiv && allow('arxiv'),
    nasaExoplanets: heuristicFallback.useNasaExoplanets && allow('nasa_exoplanets'),
    openMeteo: heuristicFallback.useOpenMeteo && allow('open_meteo'),
    pubchem: heuristicFallback.usePubChem && allow('pubchem'),
    uniprot: heuristicFallback.useUniProt && allow('uniprot'),
  };

  const selectedProviders: ProviderName[] = [];
  if (activeProviders.openalex) selectedProviders.push('openalex');
  if (activeProviders.pubmed) selectedProviders.push('pubmed');
  if (activeProviders.europePmc) selectedProviders.push('europe_pmc');
  if (activeProviders.crossref) selectedProviders.push('crossref');
  if (activeProviders.arxiv) selectedProviders.push('arxiv');
  if (activeProviders.pubchem) selectedProviders.push('pubchem');
  if (activeProviders.uniprot) selectedProviders.push('uniprot');
  if (activeProviders.nasaExoplanets) selectedProviders.push('nasa_exoplanets');
  if (activeProviders.openMeteo) selectedProviders.push('open_meteo');

  return {
    plan: {
      intent: 'scholarly_research',
      responseKind: 'scholarly',
      domain: heuristicFallback.primaryDiscipline,
      requestedInfo: ['scholarly_literature', 'findings', 'citations', 'methodology'],
      locations: extractedLocations,
      timeScope: timeRange ? 'historical' : 'unspecified',
      evidenceType: 'scholarly_literature',
      selectedProviders,
      excludedProviders: ALL_DATA_PROVIDERS.filter((p) => !selectedProviders.includes(p)),
    },
    normalizedQuery: norm,
    extractedLocations,
    requestedVariables: [],
    timeRange,
    needsLocationInput: false,
    activeProviders,
    routingRationale: heuristicFallback.routingRationale,
    searchQuery: heuristicFallback.searchTerms[0] || rawQuery.trim(),
  };
}

const RELEVANCE_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'are',
  'but',
  'not',
  'you',
  'all',
  'can',
  'had',
  'her',
  'was',
  'one',
  'our',
  'out',
  'has',
  'have',
  'been',
  'with',
  'this',
  'that',
  'from',
  'they',
  'what',
  'when',
  'where',
  'which',
  'their',
  'will',
  'about',
  'would',
  'there',
  'could',
  'other',
  'into',
  'more',
  'some',
  'such',
  'than',
  'then',
  'them',
  'these',
  'only',
  'find',
  'show',
  'give',
  'tell',
  'explain',
  'research',
  'papers',
  'paper',
  'study',
  'studies',
  'investigate',
  'compare',
  'recent',
  'latest',
  'developments',
  'overview',
  'introduction',
  'behind',
  'between',
  'relationship',
  'how',
  'why',
  'does',
  'did',
  'using',
  'based',
]);

export function extractRelevanceKeywords(query: string): string[] {
  const norm = normalizeNaturalQuery(query).toLowerCase();
  const tokens = norm
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .flatMap((t) => (t.includes('-') && t.length > 5 ? [t, ...t.split('-')] : [t]))
    .filter((t) => t.length >= 3 && !RELEVANCE_STOPWORDS.has(t));
  return Array.from(new Set(tokens));
}

/**
 * Strictly filters retrieved scholarly papers against query subject keywords.
 * Rejects unrelated Crossref/OpenAlex/PubMed records even when upstream returns HTTP 200.
 */
export function filterRelevantPapers(
  query: string,
  papers: ScientificPaper[]
): { relevant: ScientificPaper[]; rejectedCount: number } {
  const keywords = extractRelevanceKeywords(query);
  if (keywords.length === 0) {
    return { relevant: [], rejectedCount: papers.length };
  }

  const relevant: ScientificPaper[] = [];
  let rejectedCount = 0;

  // Match threshold: for 1-2 keywords require >=1 exact stem match; for 3+ require >=1 title hit OR >=2 text hits
  const minMatches = keywords.length >= 4 ? 2 : 1;

  for (const paper of papers) {
    const titleLower = (paper.title || '').toLowerCase();
    const abstractLower = (paper.abstract || '').toLowerCase();
    const journalLower = (paper.journal || '').toLowerCase();
    const combined = `${titleLower} ${abstractLower} ${journalLower}`;

    let titleHits = 0;
    let totalHits = 0;
    for (const kw of keywords) {
      const stem = kw.length >= 6 ? kw.slice(0, kw.length - 1) : kw;
      if (titleLower.includes(kw) || (stem.length >= 5 && titleLower.includes(stem))) {
        titleHits++;
        totalHits++;
      } else if (combined.includes(kw) || (stem.length >= 5 && combined.includes(stem))) {
        totalHits++;
      }
    }

    const passes =
      keywords.length <= 2 ? totalHits >= 1 : titleHits >= 1 || totalHits >= minMatches;

    if (passes) {
      relevant.push(paper);
    } else {
      rejectedCount++;
    }
  }

  return { relevant, rejectedCount };
}

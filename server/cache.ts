interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 1000 * 60 * 10; // 10 minutes
const MAX_CACHE_ENTRIES = 120;

const cache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

let cacheHits = 0;
let cacheMisses = 0;

export function getCacheStats() {
  return {
    entries: cache.size,
    hits: cacheHits,
    misses: cacheMisses,
    inFlight: inFlight.size,
  };
}

export async function withCacheAndDedup<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = DEFAULT_TTL_MS,
  shouldCache?: (value: T) => boolean
): Promise<{ data: T; cached: boolean }> {
  const now = Date.now();
  const existing = cache.get(key) as CacheEntry<T> | undefined;
  if (existing && existing.expiresAt > now) {
    cacheHits++;
    return { data: existing.value, cached: true };
  }

  const inflight = inFlight.get(key) as Promise<T> | undefined;
  if (inflight) {
    const data = await inflight;
    return { data, cached: true };
  }

  cacheMisses++;
  const promise = fetcher()
    .then((result) => {
      const okToCache = shouldCache ? shouldCache(result) : true;
      if (okToCache) {
        const currentNow = Date.now();
        if (cache.size >= MAX_CACHE_ENTRIES) {
          // Prune expired entries first so hot valid entries are preserved
          for (const [k, v] of cache.entries()) {
            if (v.expiresAt <= currentNow) cache.delete(k);
          }
        }
        if (cache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = cache.keys().next().value;
          if (oldestKey) cache.delete(oldestKey);
        }
        cache.set(key, { value: result, expiresAt: currentNow + ttlMs });
      }
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  const data = await promise;
  return { data, cached: false };
}

export async function fetchWithRetry(
  url: string,
  options: {
    timeoutMs?: number;
    retries?: number;
    userAgent?: string;
    accept?: string;
    method?: 'GET' | 'HEAD';
  } = {}
): Promise<Response> {
  const {
    timeoutMs = 9000,
    retries = 1,
    userAgent = 'SciVisionResearchConsole/2.0 (scientific-research-app)',
    accept = 'application/json, application/xml, text/xml;q=0.9, */*;q=0.8',
    method = 'GET',
  } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        signal: controller.signal,
        headers: { 'User-Agent': userAgent, Accept: accept },
      });
      if ((res.status === 429 || res.status >= 502) && attempt < retries) {
        await res.body?.cancel().catch(() => undefined);
        const delayMs = 350 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const delayMs = 350 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Upstream request failed');
}

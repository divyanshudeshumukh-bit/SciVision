import { fetchWithRetry, withCacheAndDedup } from './cache.ts';
import type {
  ClimatePoint,
  CompoundRecord,
  ExoplanetRecord,
  ProteinRecord,
  ProviderStatus,
  ScientificPaper,
} from './types.ts';

function reconstructAbstract(invertedIndex?: Record<string, number[]> | null): string {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words: [number, string][] = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (Array.isArray(positions)) {
      for (const pos of positions) {
        if (typeof pos === 'number' && pos >= 0 && pos < 500) {
          words.push([pos, word]);
        }
      }
    }
  }
  if (!words.length) return '';
  words.sort((a, b) => a[0] - b[0]);
  const text = words.map((w) => w[1]).join(' ');
  return text.length > 480 ? `${text.slice(0, 477).trim()}…` : text;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSafeHttpUrl(candidate: string | undefined | null, fallback: string): string {
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fallback on invalid URL
  }
  return fallback;
}

export async function fetchOpenAlex(
  searchQuery: string,
  maxResults = 10
): Promise<{ papers: ScientificPaper[]; status: ProviderStatus; totalCount: number }> {
  const key = `openalex:${searchQuery.toLowerCase()}:${maxResults}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const encoded = encodeURIComponent(searchQuery);
        const url = `https://api.openalex.org/works?search=${encoded}&per-page=${Math.min(
          Math.max(maxResults, 1),
          20
        )}&sort=relevance_score:desc`;
        const res = await fetchWithRetry(url);
        if (!res.ok) {
          return {
            papers: [],
            totalCount: 0,
            status: {
              provider: 'openalex' as const,
              label: 'OpenAlex Scholarly Works',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `OpenAlex returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          meta?: { count?: number };
          results?: Array<{
            id?: string;
            doi?: string | null;
            title?: string | null;
            publication_year?: number | null;
            cited_by_count?: number;
            abstract_inverted_index?: Record<string, number[]> | null;
            primary_location?: { source?: { display_name?: string | null } | null } | null;
            authorships?: Array<{ author?: { display_name?: string | null } | null }>;
            primary_topic?: { field?: { display_name?: string | null } | null } | null;
          }>;
        };

        const results = Array.isArray(json.results) ? json.results : [];
        const papers: ScientificPaper[] = results
          .filter((r) => Boolean(r.title))
          .map((r, idx) => {
            const cleanDoi = r.doi ? r.doi.replace(/^https?:\/\/doi\.org\//i, '') : undefined;
            const authors = (r.authorships ?? [])
              .map((a) => a.author?.display_name ?? '')
              .filter(Boolean)
              .slice(0, 6);
            return {
              id: r.id || `openalex-${idx}-${Date.now()}`,
              title: (r.title ?? 'Untitled work').trim(),
              authors: authors.length ? authors : ['Authors unavailable'],
              year: typeof r.publication_year === 'number' ? r.publication_year : null,
              journal: r.primary_location?.source?.display_name || 'OpenAlex Indexed Source',
              doi: cleanDoi,
              url: extractSafeHttpUrl(
                r.doi || r.id,
                `https://openalex.org/works?search=${encoded}`
              ),
              abstract: reconstructAbstract(r.abstract_inverted_index),
              source: 'OpenAlex' as const,
              citationCount: typeof r.cited_by_count === 'number' ? r.cited_by_count : undefined,
              discipline: r.primary_topic?.field?.display_name ?? undefined,
            };
          });

        const totalCount = typeof json.meta?.count === 'number' ? json.meta.count : papers.length;
        return {
          papers,
          totalCount,
          status: {
            provider: 'openalex' as const,
            label: 'OpenAlex Scholarly Works',
            status: (papers.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: papers.length,
            latencyMs: Date.now() - start,
            message:
              papers.length > 0
                ? `Retrieved ${papers.length} works (${totalCount.toLocaleString()} indexed matches)`
                : 'Query returned zero matching works',
          },
        };
      } catch (err) {
        return {
          papers: [],
          totalCount: 0,
          status: {
            provider: 'openalex' as const,
            label: 'OpenAlex Scholarly Works',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching OpenAlex',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchPubMed(
  searchQuery: string,
  maxResults = 8
): Promise<{ papers: ScientificPaper[]; status: ProviderStatus; totalCount: number }> {
  const key = `pubmed:${searchQuery.toLowerCase()}:${maxResults}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const encoded = encodeURIComponent(searchQuery);
        const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encoded}&retmode=json&retmax=${Math.min(
          Math.max(maxResults, 1),
          15
        )}&sort=relevance`;
        const searchRes = await fetchWithRetry(searchUrl);
        if (!searchRes.ok) {
          return {
            papers: [],
            totalCount: 0,
            status: {
              provider: 'pubmed' as const,
              label: 'PubMed / NCBI',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `PubMed search returned HTTP ${searchRes.status}`,
            },
          };
        }

        const searchJson = (await searchRes.json()) as {
          esearchresult?: { count?: string; idlist?: string[] };
        };
        const ids = Array.isArray(searchJson.esearchresult?.idlist)
          ? searchJson.esearchresult!.idlist!
          : [];
        const totalCount = Number(searchJson.esearchresult?.count ?? ids.length) || 0;

        if (!ids.length) {
          return {
            papers: [],
            totalCount: 0,
            status: {
              provider: 'pubmed' as const,
              label: 'PubMed / NCBI',
              status: 'partial' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: 'No PubMed articles matched this query',
            },
          };
        }

        const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(
          ','
        )}&retmode=json`;
        const sumRes = await fetchWithRetry(summaryUrl);
        if (!sumRes.ok) {
          return {
            papers: [],
            totalCount,
            status: {
              provider: 'pubmed' as const,
              label: 'PubMed / NCBI',
              status: 'partial' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Found ${totalCount} IDs; summary fetch returned HTTP ${sumRes.status}`,
            },
          };
        }

        const sumJson = (await sumRes.json()) as {
          result?: Record<
            string,
            {
              title?: string;
              fulljournalname?: string;
              source?: string;
              pubdate?: string;
              authors?: Array<{ name?: string }>;
              articleids?: Array<{ idtype?: string; value?: string }>;
            }
          >;
        };

        const resultMap = sumJson.result ?? {};
        const papers: ScientificPaper[] = [];
        for (const pmid of ids) {
          const item = resultMap[pmid];
          if (!item || !item.title) continue;
          const yearMatch = (item.pubdate ?? '').match(/(\d{4})/);
          const doiEntry = (item.articleids ?? []).find((a) => a.idtype === 'doi');
          const authors = (item.authors ?? [])
            .map((a) => a.name ?? '')
            .filter(Boolean)
            .slice(0, 6);
          papers.push({
            id: `pmid-${pmid}`,
            title: decodeXmlEntities(item.title).replace(/\.$/, ''),
            authors: authors.length ? authors : ['Authors unavailable'],
            year: yearMatch ? Number(yearMatch[1]) : null,
            journal: item.fulljournalname || item.source || 'PubMed Indexed Journal',
            doi: doiEntry?.value,
            url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`,
            abstract: '',
            source: 'PubMed',
            discipline: 'Biology & Biomedical Science',
          });
        }

        return {
          papers,
          totalCount,
          status: {
            provider: 'pubmed' as const,
            label: 'PubMed / NCBI',
            status: (papers.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: papers.length,
            latencyMs: Date.now() - start,
            message: `Retrieved ${papers.length} articles (${totalCount.toLocaleString()} PubMed matches)`,
          },
        };
      } catch (err) {
        return {
          papers: [],
          totalCount: 0,
          status: {
            provider: 'pubmed' as const,
            label: 'PubMed / NCBI',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching PubMed',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchEuropePmc(
  searchQuery: string,
  maxResults = 6
): Promise<{ papers: ScientificPaper[]; status: ProviderStatus; totalCount: number }> {
  const key = `epmc:${searchQuery.toLowerCase()}:${maxResults}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(
          searchQuery
        )}&format=json&pageSize=${Math.min(Math.max(maxResults, 1), 15)}`;
        const res = await fetchWithRetry(url);
        if (!res.ok) {
          return {
            papers: [],
            totalCount: 0,
            status: {
              provider: 'europe_pmc' as const,
              label: 'Europe PMC',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Europe PMC returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          hitCount?: number;
          resultList?: {
            result?: Array<{
              id?: string;
              source?: string;
              title?: string;
              authorString?: string;
              journalTitle?: string;
              pubYear?: string;
              doi?: string;
              citedByCount?: number;
              abstractText?: string;
            }>;
          };
        };

        const rows = json.resultList?.result ?? [];
        const papers: ScientificPaper[] = rows
          .filter((r) => Boolean(r.title))
          .map((r, i) => ({
            id: `epmc-${r.id ?? i}`,
            title: decodeXmlEntities(r.title ?? 'Untitled'),
            authors: r.authorString
              ? r.authorString.split(',').map((a) => a.trim()).filter(Boolean).slice(0, 6)
              : ['Authors unavailable'],
            year: r.pubYear ? Number(r.pubYear) || null : null,
            journal: r.journalTitle || 'Europe PMC Indexed Journal',
            doi: r.doi,
            url: r.doi
              ? `https://doi.org/${encodeURIComponent(r.doi)}`
              : `https://europepmc.org/article/${encodeURIComponent(r.source || 'MED')}/${encodeURIComponent(r.id || '')}`,
            abstract: r.abstractText ? decodeXmlEntities(r.abstractText).slice(0, 480) : '',
            source: 'Europe PMC' as const,
            citationCount: typeof r.citedByCount === 'number' ? r.citedByCount : undefined,
            discipline: 'Life & Biomedical Sciences',
          }));

        return {
          papers,
          totalCount: json.hitCount ?? papers.length,
          status: {
            provider: 'europe_pmc' as const,
            label: 'Europe PMC',
            status: (papers.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: papers.length,
            latencyMs: Date.now() - start,
            message: `Retrieved ${papers.length} works (${(json.hitCount ?? papers.length).toLocaleString()} matches)`,
          },
        };
      } catch (err) {
        return {
          papers: [],
          totalCount: 0,
          status: {
            provider: 'europe_pmc' as const,
            label: 'Europe PMC',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching Europe PMC',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchCrossref(
  searchQuery: string,
  maxResults = 6
): Promise<{ papers: ScientificPaper[]; status: ProviderStatus; totalCount: number }> {
  const key = `crossref:${searchQuery.toLowerCase()}:${maxResults}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const url = `https://api.crossref.org/works?query=${encodeURIComponent(
          searchQuery
        )}&rows=${Math.min(Math.max(maxResults, 1), 12)}`;
        const res = await fetchWithRetry(url);
        if (!res.ok) {
          return {
            papers: [],
            totalCount: 0,
            status: {
              provider: 'crossref' as const,
              label: 'Crossref DOI Registry',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Crossref returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          message?: {
            'total-results'?: number;
            items?: Array<{
              DOI?: string;
              title?: string[];
              author?: Array<{ given?: string; family?: string }>;
              'container-title'?: string[];
              published?: { 'date-parts'?: number[][] };
              'is-referenced-by-count'?: number;
              URL?: string;
            }>;
          };
        };

        const items = json.message?.items ?? [];
        const papers: ScientificPaper[] = items
          .filter((i) => Array.isArray(i.title) && i.title[0])
          .map((i, idx) => {
            const authors = (i.author ?? [])
              .map((a) => `${a.given ?? ''} ${a.family ?? ''}`.trim())
              .filter(Boolean)
              .slice(0, 6);
            return {
              id: `crossref-${i.DOI ?? idx}`,
              title: decodeXmlEntities(i.title![0]),
              authors: authors.length ? authors : ['Authors unavailable'],
              year: i.published?.['date-parts']?.[0]?.[0] ?? null,
              journal: i['container-title']?.[0] || 'Crossref Registered Work',
              doi: i.DOI,
            url: extractSafeHttpUrl(
              i.URL || (i.DOI ? `https://doi.org/${i.DOI}` : null),
              'https://api.crossref.org/'
            ),
            abstract: '',
            source: 'Crossref' as const,
            citationCount:
              typeof i['is-referenced-by-count'] === 'number'
                ? i['is-referenced-by-count']
                : undefined,
            };
          });

        return {
          papers,
          totalCount: json.message?.['total-results'] ?? papers.length,
          status: {
            provider: 'crossref' as const,
            label: 'Crossref DOI Registry',
            status: (papers.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: papers.length,
            latencyMs: Date.now() - start,
            message: `Retrieved ${papers.length} DOI metadata records`,
          },
        };
      } catch (err) {
        return {
          papers: [],
          totalCount: 0,
          status: {
            provider: 'crossref' as const,
            label: 'Crossref DOI Registry',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching Crossref',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchArxiv(
  searchQuery: string,
  maxResults = 8
): Promise<{ papers: ScientificPaper[]; status: ProviderStatus }> {
  const key = `arxiv:${searchQuery.toLowerCase()}:${maxResults}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const cleanTerms = searchQuery
          .replace(/[^\w\s-]/g, ' ')
          .trim()
          .split(/\s+/)
          .filter((w) => w.length > 2)
          .slice(0, 8)
          .join('+AND+all:');
        if (!cleanTerms) {
          return {
            papers: [],
            status: {
              provider: 'arxiv' as const,
              label: 'arXiv Preprints',
              status: 'unavailable' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: 'Query too short for arXiv search',
            },
          };
        }

        const url = `https://export.arxiv.org/api/query?search_query=all:${cleanTerms}&start=0&max_results=${Math.min(
          Math.max(maxResults, 1),
          15
        )}&sortBy=relevance&sortOrder=descending`;
        const res = await fetchWithRetry(url);
        if (!res.ok) {
          return {
            papers: [],
            status: {
              provider: 'arxiv' as const,
              label: 'arXiv Preprints',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `arXiv returned HTTP ${res.status}`,
            },
          };
        }

        const xml = await res.text();
        const entries = xml.split('<entry>').slice(1);
        const papers: ScientificPaper[] = entries.map((entry, idx) => {
          const idMatch = entry.match(/<id>([\s\S]*?)<\/id>/);
          const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
          const sumMatch = entry.match(/<summary>([\s\S]*?)<\/summary>/);
          const pubMatch = entry.match(/<published>(\d{4})/);
          const catMatch = entry.match(/<category[^>]*term="([^"]+)"/);
          const authorMatches = Array.from(
            entry.matchAll(/<name>([\s\S]*?)<\/name>/g)
          ).map((m) => decodeXmlEntities(m[1]));

          const rawIdUrl = idMatch ? decodeXmlEntities(idMatch[1]) : '';
          const rawSummary = sumMatch ? decodeXmlEntities(sumMatch[1]) : '';
          return {
            id: rawIdUrl || `arxiv-${idx}-${Date.now()}`,
            title: titleMatch ? decodeXmlEntities(titleMatch[1]) : 'Untitled preprint',
            authors: authorMatches.length ? authorMatches.slice(0, 6) : ['Authors unavailable'],
            year: pubMatch ? Number(pubMatch[1]) : null,
            journal: catMatch ? `arXiv (${catMatch[1]})` : 'arXiv Preprint',
            url: extractSafeHttpUrl(rawIdUrl, 'https://arxiv.org/'),
            abstract:
              rawSummary.length > 480 ? `${rawSummary.slice(0, 477).trim()}…` : rawSummary,
            source: 'arXiv' as const,
            discipline: catMatch ? catMatch[1] : 'Physical & Mathematical Sciences',
          };
        });

        return {
          papers,
          status: {
            provider: 'arxiv' as const,
            label: 'arXiv Preprints',
            status: (papers.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: papers.length,
            latencyMs: Date.now() - start,
            message:
              papers.length > 0
                ? `Retrieved ${papers.length} preprints from arXiv`
                : 'No arXiv preprints matched this query',
          },
        };
      } catch (err) {
        return {
          papers: [],
          status: {
            provider: 'arxiv' as const,
            label: 'arXiv Preprints',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching arXiv',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchPubChemCompound(
  searchQuery: string
): Promise<{ compounds: CompoundRecord[]; status: ProviderStatus }> {
  // Extract candidate compound word from query safely
  const candidates = searchQuery
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 4 &&
        !/^(what|with|from|that|this|into|about|chemical|chemistry|molecule|molecular|compound|structure|formula|properties|explain|compare|research|recent|between|energy|battery|batteries|reaction|catalyst|catalysis|mechanism|mechanisms|effect|effects|synthesis|analysis|solid|state|binding|toxicity|role|human|how|does)$/i.test(
          w
        )
    );

  const term = candidates[0];
  if (!term) {
    return {
      compounds: [],
      status: {
        provider: 'pubchem',
        label: 'PubChem PUG REST',
        status: 'unavailable',
        recordCount: 0,
        message: 'No specific chemical compound name detected in query.',
      },
    };
  }

  const key = `pubchem:${term.toLowerCase()}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(
          term
        )}/property/MolecularFormula,MolecularWeight,IUPACName,XLogP,HBondDonorCount,HBondAcceptorCount/JSON`;
        const res = await fetchWithRetry(url, { timeoutMs: 8000 });
        if (res.status === 404) {
          return {
            compounds: [],
            status: {
              provider: 'pubchem' as const,
              label: 'PubChem PUG REST',
              status: 'partial' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `No PubChem compound found matching "${term}"`,
            },
          };
        }
        if (!res.ok) {
          return {
            compounds: [],
            status: {
              provider: 'pubchem' as const,
              label: 'PubChem PUG REST',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `PubChem returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          PropertyTable?: { Properties?: Array<Record<string, unknown>> };
        };
        const props = json.PropertyTable?.Properties ?? [];
        const compounds: CompoundRecord[] = props
          .filter((p) => Number.isFinite(Number(p.CID)) && Number(p.CID) > 0)
          .slice(0, 5)
          .map((p) => {
            const cid = Number(p.CID);
            return {
              cid,
              name: term,
              molecularFormula: String(p.MolecularFormula ?? '—'),
              molecularWeight: String(p.MolecularWeight ?? '—'),
              iupacName: String(p.IUPACName ?? '—'),
              xlogp: typeof p.XLogP === 'number' ? p.XLogP : null,
              hBondDonor: typeof p.HBondDonorCount === 'number' ? p.HBondDonorCount : null,
              hBondAcceptor:
                typeof p.HBondAcceptorCount === 'number' ? p.HBondAcceptorCount : null,
              url: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
            };
          });

        return {
          compounds,
          status: {
            provider: 'pubchem' as const,
            label: 'PubChem PUG REST',
            status: (compounds.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: compounds.length,
            latencyMs: Date.now() - start,
            message: `Retrieved ${compounds.length} compound profile(s) for "${term}"`,
          },
        };
      } catch (err) {
        return {
          compounds: [],
          status: {
            provider: 'pubchem' as const,
            label: 'PubChem PUG REST',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching PubChem',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchUniProtProteins(
  searchQuery: string,
  maxResults = 6
): Promise<{ proteins: ProteinRecord[]; status: ProviderStatus }> {
  const cleanTerm = searchQuery
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 4)
    .join(' ');
  if (cleanTerm.length < 2) {
    return {
      proteins: [],
      status: {
        provider: 'uniprot',
        label: 'UniProtKB Proteins',
        status: 'unavailable',
        recordCount: 0,
        message: 'No valid protein or gene search term extracted from query.',
      },
    };
  }
  const key = `uniprot:${cleanTerm.toLowerCase()}:${maxResults}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const url = `https://rest.uniprot.org/uniprotkb/search?query=${encodeURIComponent(
          cleanTerm
        )}&size=${Math.min(Math.max(maxResults, 1), 12)}&format=json`;
        const res = await fetchWithRetry(url, { timeoutMs: 9000 });
        if (!res.ok) {
          return {
            proteins: [],
            status: {
              provider: 'uniprot' as const,
              label: 'UniProtKB Proteins',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `UniProt returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          results?: Array<{
            entryType?: string;
            primaryAccession?: string;
            uniProtkbId?: string;
            organism?: { scientificName?: string };
            proteinDescription?: {
              recommendedName?: { fullName?: { value?: string } };
              submissionNames?: Array<{ fullName?: { value?: string } }>;
            };
            genes?: Array<{ geneName?: { value?: string } }>;
            sequence?: { length?: number };
          }>;
        };

        const rows = json.results ?? [];
        const proteins: ProteinRecord[] = rows.map((r) => ({
          accession: r.primaryAccession || 'Unknown',
          entryName: r.uniProtkbId || '—',
          proteinName:
            r.proteinDescription?.recommendedName?.fullName?.value ||
            r.proteinDescription?.submissionNames?.[0]?.fullName?.value ||
            'Unnamed protein',
          organism: r.organism?.scientificName || 'Unknown organism',
          geneNames: (r.genes ?? [])
            .map((g) => g.geneName?.value ?? '')
            .filter(Boolean)
            .slice(0, 3),
          lengthAa: typeof r.sequence?.length === 'number' ? r.sequence.length : null,
          reviewed: Boolean(r.entryType?.toLowerCase().includes('swiss-prot')),
          url: r.primaryAccession
            ? `https://www.uniprot.org/uniprotkb/${encodeURIComponent(r.primaryAccession)}`
            : 'https://www.uniprot.org/uniprotkb/',
        }));

        return {
          proteins,
          status: {
            provider: 'uniprot' as const,
            label: 'UniProtKB Proteins',
            status: (proteins.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: proteins.length,
            latencyMs: Date.now() - start,
            message: `Retrieved ${proteins.length} protein entries from UniProtKB`,
          },
        };
      } catch (err) {
        return {
          proteins: [],
          status: {
            provider: 'uniprot' as const,
            label: 'UniProtKB Proteins',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching UniProt',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchNasaExoplanets(options?: {
  limit?: number;
  method?: string;
  search?: string;
}): Promise<{ exoplanets: ExoplanetRecord[]; status: ProviderStatus }> {
  const limit = Math.min(Math.max(options?.limit ?? 80, 10), 200);
  const method = options?.method ?? 'All';
  const search = options?.search ?? '';
  const key = `nasa:${limit}:${method}:${search.toLowerCase()}`;
  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const clauses: string[] = ['pl_rade is not null', 'pl_orbper is not null'];
        const allowedMethods = new Set([
          'Transit',
          'Radial Velocity',
          'Microlensing',
          'Imaging',
          'Astrometry',
          'Transit Timing Variations',
          'Eclipse Timing Variations',
          'Orbital Brightness Modulation',
          'Pulsar Timing',
          'Disk Kinematics',
        ]);
        if (method && method !== 'All' && allowedMethods.has(method)) {
          clauses.push(`discoverymethod='${method}'`);
        }
        if (search && search.trim()) {
          const safeSearch = search.replace(/[^a-zA-Z0-9\s+-]/g, '').trim().slice(0, 60);
          if (safeSearch) {
            clauses.push(`lower(pl_name) like '%${safeSearch.toLowerCase()}%'`);
          }
        }

        const adql = `select top ${limit} pl_name,pl_rade,pl_bmasse,pl_orbper,pl_eqt,disc_year,discoverymethod,sy_dist,st_teff from pscomppars where ${clauses.join(
          ' and '
        )} order by disc_year desc`;
        const url = `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=${encodeURIComponent(
          adql
        )}&format=json`;
        const res = await fetchWithRetry(url, { timeoutMs: 12000 });
        if (!res.ok) {
          return {
            exoplanets: [],
            status: {
              provider: 'nasa_exoplanets' as const,
              label: 'NASA Exoplanet Archive',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `NASA TAP service returned HTTP ${res.status}`,
            },
          };
        }

        const rows = (await res.json()) as Array<Record<string, unknown>>;
        const exoplanets: ExoplanetRecord[] = (Array.isArray(rows) ? rows : []).map((r) => ({
          name: String(r.pl_name ?? 'Unknown'),
          radiusEarth: typeof r.pl_rade === 'number' ? Number(r.pl_rade.toFixed(2)) : null,
          massEarth: typeof r.pl_bmasse === 'number' ? Number(r.pl_bmasse.toFixed(2)) : null,
          orbitalPeriodDays:
            typeof r.pl_orbper === 'number' ? Number(r.pl_orbper.toFixed(2)) : null,
          equilibriumTempK: typeof r.pl_eqt === 'number' ? Math.round(r.pl_eqt) : null,
          discoveryYear: typeof r.disc_year === 'number' ? r.disc_year : null,
          discoveryMethod: String(r.discoverymethod ?? 'Unknown'),
          distanceParsec:
            typeof r.sy_dist === 'number' ? Number(r.sy_dist.toFixed(1)) : null,
          stellarTempK: typeof r.st_teff === 'number' ? Math.round(r.st_teff) : null,
        }));

        return {
          exoplanets,
          status: {
            provider: 'nasa_exoplanets' as const,
            label: 'NASA Exoplanet Archive',
            status: (exoplanets.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: exoplanets.length,
            latencyMs: Date.now() - start,
            message: `Loaded ${exoplanets.length} confirmed exoplanets from Caltech/NASA TAP`,
          },
        };
      } catch (err) {
        return {
          exoplanets: [],
          status: {
            provider: 'nasa_exoplanets' as const,
            label: 'NASA Exoplanet Archive',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message:
              err instanceof Error ? err.message : 'Network error reaching NASA Exoplanet Archive',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export async function fetchOpenMeteoClimate(options: {
  latitude: number;
  longitude: number;
  startYear: number;
  endYear: number;
  granularity?: 'annual' | 'monthly';
}): Promise<{ points: ClimatePoint[]; status: ProviderStatus; elevation?: number }> {
  const lat = Math.max(-90, Math.min(90, options.latitude));
  const lon = Math.max(-180, Math.min(180, options.longitude));
  const currentMaxYear = new Date().getFullYear() - 1;
  const sYear = Math.max(1950, Math.min(currentMaxYear, Math.round(options.startYear)));
  const eYear = Math.max(sYear, Math.min(currentMaxYear, Math.round(options.endYear)));
  const granularity = options.granularity ?? 'annual';
  const key = `meteo:${lat.toFixed(2)}:${lon.toFixed(2)}:${sYear}:${eYear}:${granularity}`;

  const { data, cached } = await withCacheAndDedup(
    key,
    async () => {
      const start = Date.now();
      try {
        const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(
          4
        )}&longitude=${lon.toFixed(
          4
        )}&start_date=${sYear}-01-01&end_date=${eYear}-12-31&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=UTC`;
        const res = await fetchWithRetry(url, { timeoutMs: 12000 });
        if (!res.ok) {
          return {
            points: [],
            status: {
              provider: 'open_meteo' as const,
              label: 'Open-Meteo ERA5 Reanalysis',
              status: 'failed' as const,
              recordCount: 0,
              latencyMs: Date.now() - start,
              message: `Open-Meteo returned HTTP ${res.status}`,
            },
          };
        }

        const json = (await res.json()) as {
          elevation?: number;
          daily?: {
            time?: string[];
            temperature_2m_mean?: Array<number | null>;
            temperature_2m_max?: Array<number | null>;
            temperature_2m_min?: Array<number | null>;
            precipitation_sum?: Array<number | null>;
          };
        };

        const times = json.daily?.time ?? [];
        const means = json.daily?.temperature_2m_mean ?? [];
        const maxs = json.daily?.temperature_2m_max ?? [];
        const mins = json.daily?.temperature_2m_min ?? [];
        const precs = json.daily?.precipitation_sum ?? [];

        const buckets = new Map<
          string,
          { meanSum: number; meanN: number; maxSum: number; maxN: number; minSum: number; minN: number; precSum: number; precN: number }
        >();

        for (let i = 0; i < times.length; i++) {
          const dateStr = times[i];
          if (!dateStr) continue;
          const bKey = granularity === 'monthly' ? dateStr.slice(0, 7) : dateStr.slice(0, 4);
          let b = buckets.get(bKey);
          if (!b) {
            b = { meanSum: 0, meanN: 0, maxSum: 0, maxN: 0, minSum: 0, minN: 0, precSum: 0, precN: 0 };
            buckets.set(bKey, b);
          }
          if (typeof means[i] === 'number') {
            b.meanSum += means[i]!;
            b.meanN++;
          }
          if (typeof maxs[i] === 'number') {
            b.maxSum += maxs[i]!;
            b.maxN++;
          }
          if (typeof mins[i] === 'number') {
            b.minSum += mins[i]!;
            b.minN++;
          }
          if (typeof precs[i] === 'number') {
            b.precSum += precs[i]!;
            b.precN++;
          }
        }

        const points: ClimatePoint[] = Array.from(buckets.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([period, b]) => ({
            period,
            tempMeanC: b.meanN ? Number((b.meanSum / b.meanN).toFixed(2)) : null,
            tempMaxC: b.maxN ? Number((b.maxSum / b.maxN).toFixed(2)) : null,
            tempMinC: b.minN ? Number((b.minSum / b.minN).toFixed(2)) : null,
            precipitationMm: b.precN ? Number(b.precSum.toFixed(1)) : null,
          }));

        return {
          points,
          elevation: json.elevation,
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo ERA5 Reanalysis',
            status: (points.length > 0 ? 'complete' : 'partial') as ProviderStatus['status'],
            recordCount: points.length,
            latencyMs: Date.now() - start,
            message: `Aggregated ${times.length.toLocaleString()} daily ERA5 observations into ${points.length} ${granularity} bins`,
          },
        };
      } catch (err) {
        return {
          points: [],
          status: {
            provider: 'open_meteo' as const,
            label: 'Open-Meteo ERA5 Reanalysis',
            status: 'failed' as const,
            recordCount: 0,
            latencyMs: Date.now() - start,
            message: err instanceof Error ? err.message : 'Network error reaching Open-Meteo',
          },
        };
      }
    },
    undefined,
    (v) => v.status.status === 'complete'
  );

  return { ...data, status: { ...data.status, cached } };
}

export interface HeuristicRoute {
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
  imageKey?:
    | 'nexus'
    | 'quantumOptics'
    | 'jwstNebula'
    | 'oceanCurrents'
    | 'crisprHelix'
    | 'earthRadiation';
}

export function routeDisciplineHeuristic(query: string): HeuristicRoute {
  const q = query.toLowerCase();

  // Strip non-biological "cell" phrases and non-climate "temperature" qualifiers before matching
  const bioText = q.replace(
    /\b(solar|fuel|photovoltaic|battery|electrochemical|unit|memory|load|galvanic|voltaic)\s+cells?\b/gi,
    ' '
  );
  const climateText = q.replace(
    /\b(high|low|room|critical|curie|neel|transition|body|color|colour|effective|equilibrium|melting|boiling|sintering|annealing|debye|fermi|kelvin|core|stellar|surface|plasma)[- ]temperature\b/gi,
    ' '
  );

  const isNeuro =
    /\b(synap|hippocamp|neuron|neural|cortical|cortex|cerebral|brain|episodic memory|memory consolidation|neuroplast|neurotransmitt|axon|dendrit|alzheimer|parkinson|eeg|fmri|neuroscien)/i.test(
      q
    );
  const isMicro =
    /\b(antimicrobial|antibiotic|efflux pump|pseudomonas|staphylococc|escherichia|e\.?\s*coli|salmonella|pathogen|biofilm|microbiolog|microbiome|virolog|immunolog|mrna vaccine|vaccine|bacteriophage|pathogenesis)/i.test(
      q
    );
  const isBio =
    /\b(organism|extremophil|bacteri|microb|species|biodivers|evolut|cells?|cellular|ecolog|ecosystem|marine|animal|plant|fung|enzym|protein|metabol|habitat|surviv|adapt|coral|reef|cyanobacteri|synthetic bio|bioengineer|photosynth|algae)/i.test(
      bioText
    );
  const isGenetics =
    /\b(gene|dna|rna|crispr|cas9|genom|genetic|mutat|epigenet|molecular\s+(?:bio|genet|cell|med|evol|sequenc)|pcr|mrna|sequenc|chromosom|editing|biotech|alphafold)/i.test(
      q
    );
  const isSpace =
    /\b(exoplanet|planet|orbit|galax|black hole|nebula|jwst|telescop|star|supernova|cosmolog|astrophys|astronom|mars|jupiter|kepler|trappist|k2-18|solar system|dark matter|redshift|pulsar)/i.test(
      q
    );
  const isClimate =
    /\b(climate|temperature|warming|co2|carbon dioxide|greenhouse|ocean heat|ocean temp|sea level|glacier|ice sheet|precipit|rainfall|drought|el nino|enso|albedo|radiative|methane emission|weather|monsoon|cyclone|arctic|antarctic)/i.test(
      climateText
    );
  const isMaterials =
    /\b(perovskite|bandgap|solar cell|photovoltaic|composite|carbon fiber|alloy|ceramic|graphene|nanotub|nanomaterial|metamaterial|piezoelectr|polymer blend|semiconductor|materials science|crystal defect)/i.test(
      q
    );
  const isEngineering =
    /\b(finite element|stress analysis|wing spar|aerodynam|fluid dynamics|structural|turbomachin|beam deflection|fracture mechanic|fatigue life|control system|circuit|signal process|robotics|actuator|thermodynamic cycle)/i.test(
      q
    );
  const isPhysics =
    /\b(superconduct|quantum|relativ|photon|laser|interfer|gravitational wave|ligo|plasma|fusion|thermodynam|entropy|particle|electron|fermion|boson|magnet|wave|optic|mechanic|semiconduct|cuprate)/i.test(
      q
    );
  const isChem =
    /\b(chemic|chemistry|molecul|catalys|reaction|batter|electrochem|lithium|polymer|isotop|crystal|spectroscop|solvent|synthesis|oxide|organic|caffeine|aspirin|ethanol|methane|glucose|dopamine|serotonin)/i.test(
      q
    );
  const isEarth =
    /\b(geolog|earthquake|seismic|tecton|volcan|mineral|rock|soil|sediment|mantle|crust|erosion|hydrolog|watershed|paleoclimat|geophys)/i.test(
      q
    );
  const isMath =
    /\b(fourier|eigenvalue|differential equation|theorem|topolog|probabilit|statistic|stochastic|bayesian|regression|algorithm|optimiz|manifold|matrix|spectral estimation|chaos)/i.test(
      q
    );

  const disciplines: string[] = [];
  if (isGenetics) disciplines.push('Genetics & Molecular Science');
  if (isNeuro) disciplines.push('Neuroscience');
  if (isMicro) disciplines.push('Microbiology & Immunology');
  if (isBio && !disciplines.includes('Microbiology & Immunology')) {
    disciplines.push('Biology & Biotechnology');
  } else if (isBio && /\b(extremophil|hydrothermal|biodivers|marine|ecosystem|cyanobacteri|synthetic bio)\b/i.test(q)) {
    disciplines.push('Biology & Biotechnology');
  }
  if (isClimate) disciplines.push('Climate & Environmental Science');
  if (isSpace) disciplines.push('Astronomy & Space Science');
  if (isMaterials) disciplines.push('Materials Science');
  if (isPhysics || isEngineering) disciplines.push('Physics & Engineering');
  if (isChem) disciplines.push('Chemistry');
  if (isEarth) disciplines.push('Earth Science & Geology');
  if (isMath) disciplines.push('Mathematics & Statistics');

  if (!disciplines.length) {
    disciplines.push('Interdisciplinary Science');
  }

  const primary = disciplines[0];
  const secondary = disciplines.slice(1);

  const isLifeScience = isBio || isGenetics || isNeuro || isMicro;
  const useNasaExoplanets =
    isSpace &&
    /\b(exoplanet|kepler|trappist|k2-18|planet|atmospher|habitab|transit)/i.test(q);
  const useOpenMeteo =
    isClimate &&
    !isSpace &&
    !isPhysics &&
    !isMaterials &&
    /\b(temperature|climate|warming|rain|precip|weather|ocean temp|anomaly|monsoon|drought)/i.test(
      climateText
    );
  const usePubMed =
    isLifeScience || isChem || isClimate || primary === 'Interdisciplinary Science';
  const useEuropePmc = isLifeScience;
  const useCrossref =
    primary === 'Interdisciplinary Science' || isChem || isEarth || isMaterials || isEngineering;
  const useArxiv =
    isPhysics ||
    isEngineering ||
    isMaterials ||
    isSpace ||
    isMath ||
    isEarth ||
    primary === 'Interdisciplinary Science';
  const usePubChem = isChem && !isMaterials;
  const useUniProt =
    isGenetics || /\b(protein|enzyme|cas9|hemoglobin|insulin|efflux pump)\b/i.test(q);

  let imageKey: HeuristicRoute['imageKey'] = 'nexus';
  if (isGenetics || (isLifeScience && !isClimate)) imageKey = 'crisprHelix';
  else if (isSpace) imageKey = 'jwstNebula';
  else if (isClimate && /\b(ocean|marine|sea|current)/i.test(q)) imageKey = 'oceanCurrents';
  else if (isClimate || isEarth) imageKey = 'earthRadiation';
  else if (isPhysics || isMaterials || isEngineering) imageKey = 'quantumOptics';

  const cleanedSearch = query
    .replace(
      /^(how do|how does|why is|why do|explain|investigate|compare|research|what is|what are|tell me about)\s+/i,
      ''
    )
    .replace(/\?+$/, '')
    .trim();

  return {
    primaryDiscipline: primary,
    secondaryDisciplines: secondary,
    routingRationale: `Matched domain terminology for ${disciplines.join(', ')}. Selected ${[
      'OpenAlex',
      usePubMed ? 'PubMed' : null,
      useEuropePmc ? 'Europe PMC' : null,
      useCrossref ? 'Crossref' : null,
      useArxiv ? 'arXiv' : null,
      usePubChem ? 'PubChem' : null,
      useUniProt ? 'UniProtKB' : null,
      useNasaExoplanets ? 'NASA Exoplanet Archive' : null,
      useOpenMeteo ? 'Open-Meteo ERA5' : null,
    ]
      .filter(Boolean)
      .join(', ')}.`,
    searchTerms: [cleanedSearch || query],
    usePubMed,
    useEuropePmc,
    useCrossref,
    useArxiv,
    useNasaExoplanets,
    useOpenMeteo,
    usePubChem,
    useUniProt,
    imageKey,
  };
}

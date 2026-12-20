import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type {
  ProviderStatus,
  ResearchResponse,
  ScientificPaper,
} from './types.ts';

const IntentClassificationSchema = z.object({
  primaryDiscipline: z.string().min(1),
  secondaryDisciplines: z.array(z.string()),
  routingRationale: z.string().min(1),
  searchQuery: z.string().min(1),
  usePubMed: z.boolean(),
  useArxiv: z.boolean(),
  useNasaExoplanets: z.boolean(),
  useOpenMeteo: z.boolean(),
});

const SynthesisResultSchema = z.object({
  overview: z.string().min(1),
  mainFindings: z.array(z.string()),
  scientificExplanations: z.array(
    z.object({
      heading: z.string(),
      content: z.string(),
    })
  ),
  methodology: z.string(),
  limitations: z.array(z.string()),
  relatedQuestions: z.array(z.string()),
});

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim() && key !== 'MY_GEMINI_API_KEY');
}

export interface IntentClassification {
  primaryDiscipline: string;
  secondaryDisciplines: string[];
  routingRationale: string;
  searchQuery: string;
  usePubMed: boolean;
  useArxiv: boolean;
  useNasaExoplanets: boolean;
  useOpenMeteo: boolean;
}

export async function classifyIntentWithGemini(
  query: string
): Promise<{ classification: IntentClassification | null; error?: string }> {
  const ai = getClient();
  if (!ai) {
    return { classification: null, error: 'GEMINI_API_KEY not configured' };
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are the scientific query router for SciVision. Classify the user research question into its accurate scientific discipline(s), craft a concise keyword search query for scholarly APIs (OpenAlex/PubMed/arXiv), and decide which live scientific providers to query. NEVER route biology/extremophiles/earth-life questions to exoplanet astronomy just because words like "Earth" or "environment" appear.',
      input: `User scientific question: "${query}"`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            primaryDiscipline: { type: 'string' },
            secondaryDisciplines: { type: 'array', items: { type: 'string' } },
            routingRationale: { type: 'string' },
            searchQuery: {
              type: 'string',
              description: 'Concise 3 to 7 keyword scientific search query without filler words',
            },
            usePubMed: { type: 'boolean' },
            useArxiv: { type: 'boolean' },
            useNasaExoplanets: { type: 'boolean' },
            useOpenMeteo: { type: 'boolean' },
          },
          required: [
            'primaryDiscipline',
            'secondaryDisciplines',
            'routingRationale',
            'searchQuery',
            'usePubMed',
            'useArxiv',
            'useNasaExoplanets',
            'useOpenMeteo',
          ],
        },
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) return { classification: null, error: 'Empty router output' };
    const parsedJson = IntentClassificationSchema.safeParse(JSON.parse(text));
    if (!parsedJson.success) {
      return { classification: null, error: 'Router returned malformed schema' };
    }
    return { classification: parsedJson.data };
  } catch (err) {
    return {
      classification: null,
      error: err instanceof Error ? err.message : 'Gemini routing error',
    };
  }
}

export interface SynthesisResult {
  overview: string;
  mainFindings: string[];
  scientificExplanations: { heading: string; content: string }[];
  methodology: string;
  limitations: string[];
  relatedQuestions: string[];
}

export async function synthesizeWithGemini(params: {
  query: string;
  primaryDiscipline: string;
  secondaryDisciplines: string[];
  papers: ScientificPaper[];
  numericSummary: string;
}): Promise<{ synthesis: SynthesisResult | null; status: ProviderStatus }> {
  const start = Date.now();
  const ai = getClient();
  if (!ai) {
    return {
      synthesis: null,
      status: {
        provider: 'gemini_synthesis',
        label: 'Gemini Evidence Synthesis',
        status: 'unavailable',
        recordCount: 0,
        latencyMs: Date.now() - start,
        message: 'GEMINI_API_KEY is not configured in the server environment.',
      },
    };
  }

  const evidenceDigest = params.papers
    .slice(0, 12)
    .map(
      (p, i) =>
        `[${i + 1}] (${p.source}, ${p.year ?? 'n.d.'}) "${p.title}" — ${p.authors
          .slice(0, 3)
          .join(', ')}. Journal: ${p.journal}. Citations: ${
          p.citationCount ?? 'N/A'
        }. ${p.abstract ? `Abstract snippet: ${p.abstract.slice(0, 260)}` : ''}`
    )
    .join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are SciVision’s evidence-based scientific research synthesizer. Produce clear, accurate, peer-review-grade summaries grounded strictly in standard scientific consensus and the retrieved literature below. Cite retrieved sources inline using [1], [2], etc. NEVER invent fake DOIs, fake study titles, fake sample sizes, or fabricated statistics. State clearly where evidence is partial or debated.',
      input: [
        `Research question: ${params.query}`,
        `Discipline: ${params.primaryDiscipline}${
          params.secondaryDisciplines.length
            ? ` (Secondary: ${params.secondaryDisciplines.join(', ')})`
            : ''
        }`,
        `Retrieved dataset/numerical summary: ${params.numericSummary || 'Literature-only retrieval.'}`,
        `Retrieved peer-reviewed literature:\n${evidenceDigest || 'No papers returned from live providers.'}`,
        'Return structured JSON matching the requested schema.',
      ].join('\n\n'),
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overview: { type: 'string' },
            mainFindings: { type: 'array', items: { type: 'string' } },
            scientificExplanations: {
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
            methodology: { type: 'string' },
            limitations: { type: 'array', items: { type: 'string' } },
            relatedQuestions: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'overview',
            'mainFindings',
            'scientificExplanations',
            'methodology',
            'limitations',
            'relatedQuestions',
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      return {
        synthesis: null,
        status: {
          provider: 'gemini_synthesis',
          label: 'Gemini Evidence Synthesis',
          status: 'failed',
          recordCount: 0,
          latencyMs: Date.now() - start,
          message: 'Model returned an empty response.',
        },
      };
    }

    const parsedJson = SynthesisResultSchema.safeParse(JSON.parse(raw));
    if (!parsedJson.success) {
      return {
        synthesis: null,
        status: {
          provider: 'gemini_synthesis',
          label: 'Gemini Evidence Synthesis',
          status: 'failed',
          recordCount: 0,
          latencyMs: Date.now() - start,
          message: 'Model returned JSON that did not match the expected synthesis schema.',
        },
      };
    }
    const parsed = parsedJson.data;
    return {
      synthesis: parsed,
      status: {
        provider: 'gemini_synthesis',
        label: 'Gemini Evidence Synthesis',
        status: 'complete',
        recordCount: parsed.mainFindings.length,
        latencyMs: Date.now() - start,
        message: 'Synthesised using gemini-helium grounded in retrieved records.',
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini synthesis failed';
    return {
      synthesis: null,
      status: {
        provider: 'gemini_synthesis',
        label: 'Gemini Evidence Synthesis',
        status: 'failed',
        recordCount: 0,
        latencyMs: Date.now() - start,
        message: msg,
      },
    };
  }
}

export function buildFallbackSynthesisNotice(
  papers: ScientificPaper[],
  geminiStatus: ProviderStatus
): Pick<
  ResearchResponse,
  'overview' | 'mainFindings' | 'scientificExplanations' | 'methodology' | 'limitations' | 'relatedQuestions'
> {
  const sources = Array.from(new Set(papers.map((p) => p.source))).join(', ');
  return {
    overview:
      papers.length > 0
        ? `Live literature retrieval succeeded with ${papers.length} real records from ${sources}. Automated AI narrative synthesis is currently ${geminiStatus.status} (${geminiStatus.message ?? 'unavailable'}), so the verified papers, metrics, and charts below are presented directly without fabricated commentary.`
        : `No live literature records were returned and AI narrative synthesis is ${geminiStatus.status} (${geminiStatus.message ?? 'unavailable'}).`,
    mainFindings: papers
      .slice(0, 4)
      .map(
        (p, idx) =>
          `[${idx + 1}] ${p.title} (${p.year ?? 'n.d.'}, ${p.journal}${
            typeof p.citationCount === 'number' ? `, ${p.citationCount} citations` : ''
          }).`
      ),
    scientificExplanations: [],
    methodology:
      'Direct multi-provider retrieval from live open scientific APIs. No synthetic or mock data was substituted.',
    limitations: [
      `Gemini synthesis status: ${geminiStatus.status}${
        geminiStatus.message ? ` — ${geminiStatus.message}` : ''
      }.`,
      'Abstract snippet availability varies by repository (OpenAlex, Europe PMC, and arXiv typically include abstracts; PubMed eSummary and Crossref omit them).',
    ],
    relatedQuestions: [],
  };
}

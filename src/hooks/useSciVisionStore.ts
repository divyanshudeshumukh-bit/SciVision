import { useCallback, useEffect, useState } from 'react';
import type {
  AppSettings,
  DynamicChartSpec,
  ResearchResponse,
  SavedDatasetRecord,
  SavedVisualisationRecord,
  ScientificPaper,
  WorkspaceId,
} from '../types/scivision';

const KEYS = {
  history: 'scivision_v2_history',
  savedResultIds: 'scivision_v2_saved_results',
  savedPapers: 'scivision_v2_saved_papers',
  savedDatasets: 'scivision_v2_saved_datasets',
  savedCharts: 'scivision_v2_saved_charts',
  settings: 'scivision_v2_settings',
};

const DEFAULT_SETTINGS: AppSettings = {
  showOpeningAnimation: true,
  defaultCitationFormat: 'APA',
  externalFastApiUrl: '',
  providers: {
    openalex: true,
    pubmed: true,
    europe_pmc: true,
    crossref: true,
    arxiv: true,
    nasa_exoplanets: true,
    open_meteo: true,
    pubchem: true,
    uniprot: true,
  },
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function buildSavedChartId(chartId: string, contextQuery?: string): string {
  const ctx = (contextQuery ?? 'global').trim().toLowerCase();
  if (!ctx || ctx === 'global') return `${chartId}-global`;
  let hash = 5381;
  for (let i = 0; i < ctx.length; i++) {
    hash = ((hash << 5) + hash + ctx.charCodeAt(i)) >>> 0;
  }
  return `${chartId}-${hash.toString(36)}`;
}

export function useSciVisionStore() {
  const [workspace, setWorkspace] = useState<WorkspaceId>('home');
  const [initialState] = useState(() => {
    const initialHistory = readJson<ResearchResponse[]>(KEYS.history, []);
    const storedSettings = readJson<Partial<AppSettings>>(KEYS.settings, {});
    return {
      history: initialHistory,
      activeResult: initialHistory[0] ?? null,
      savedResultIds: readJson<string[]>(KEYS.savedResultIds, []),
      savedPapers: readJson<ScientificPaper[]>(KEYS.savedPapers, []),
      savedDatasets: readJson<SavedDatasetRecord[]>(KEYS.savedDatasets, []),
      savedCharts: readJson<SavedVisualisationRecord[]>(KEYS.savedCharts, []),
      settings: {
        ...DEFAULT_SETTINGS,
        ...storedSettings,
        providers: {
          ...DEFAULT_SETTINGS.providers,
          ...(storedSettings.providers ?? {}),
        },
      },
    };
  });

  const [history, setHistory] = useState<ResearchResponse[]>(initialState.history);
  const [activeResult, setActiveResult] = useState<ResearchResponse | null>(
    initialState.activeResult
  );
  const [savedResultIds, setSavedResultIds] = useState<string[]>(initialState.savedResultIds);
  const [savedPapers, setSavedPapers] = useState<ScientificPaper[]>(initialState.savedPapers);
  const [savedDatasets, setSavedDatasets] = useState<SavedDatasetRecord[]>(
    initialState.savedDatasets
  );
  const [savedCharts, setSavedCharts] = useState<SavedVisualisationRecord[]>(
    initialState.savedCharts
  );
  const [settings, setSettings] = useState<AppSettings>(initialState.settings);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEYS.history, JSON.stringify(history.slice(0, 40)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEYS.savedResultIds, JSON.stringify(savedResultIds));
    } catch {
      // ignore
    }
  }, [savedResultIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEYS.savedPapers, JSON.stringify(savedPapers));
    } catch {
      // ignore
    }
  }, [savedPapers]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEYS.savedDatasets, JSON.stringify(savedDatasets));
    } catch {
      // ignore
    }
  }, [savedDatasets]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEYS.savedCharts, JSON.stringify(savedCharts));
    } catch {
      // ignore
    }
  }, [savedCharts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEYS.settings, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  const navigate = useCallback((next: WorkspaceId) => {
    setWorkspace(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const recordResearchResult = useCallback((result: ResearchResponse) => {
    setActiveResult(result);
    setHistory((prev) => [result, ...prev.filter((r) => r.id !== result.id)].slice(0, 40));
  }, []);

  const openHistoryItem = useCallback((item: ResearchResponse) => {
    setActiveResult(item);
    setWorkspace('research');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const deleteHistoryItem = useCallback(
    (id: string) => {
      const next = history.filter((item) => item.id !== id);
      setHistory(next);
      if (activeResult?.id === id) {
        setActiveResult(next[0] ?? null);
      }
      setSavedResultIds((prev) => prev.filter((sid) => sid !== id));
    },
    [history, activeResult]
  );

  const clearHistory = useCallback(() => {
    setHistory([]);
    setSavedResultIds([]);
    setActiveResult(null);
  }, []);

  const toggleSaveResult = useCallback((id: string) => {
    setSavedResultIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [id, ...prev]
    );
  }, []);

  const toggleSavePaper = useCallback((paper: ScientificPaper) => {
    setSavedPapers((prev) =>
      prev.some((p) => p.id === paper.id)
        ? prev.filter((p) => p.id !== paper.id)
        : [paper, ...prev]
    );
  }, []);

  const saveDataset = useCallback((dataset: Omit<SavedDatasetRecord, 'savedAt'>) => {
    setSavedDatasets((prev) => {
      if (prev.some((d) => d.id === dataset.id)) return prev;
      return [{ ...dataset, savedAt: new Date().toISOString() }, ...prev];
    });
  }, []);

  const removeDataset = useCallback((id: string) => {
    setSavedDatasets((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const saveChart = useCallback((chart: DynamicChartSpec, contextQuery?: string) => {
    const id = buildSavedChartId(chart.id, contextQuery);
    setSavedCharts((prev) => {
      if (prev.some((c) => c.id === id)) return prev;
      return [
        { id, savedAt: new Date().toISOString(), chart, contextQuery },
        ...prev,
      ];
    });
  }, []);

  const removeChart = useCallback((id: string) => {
    setSavedCharts((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...patch,
      providers: patch.providers
        ? { ...prev.providers, ...patch.providers }
        : prev.providers,
    }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const totalSavedCount =
    savedResultIds.length +
    savedPapers.length +
    savedDatasets.length +
    savedCharts.length;

  return {
    workspace,
    navigate,
    history,
    activeResult,
    setActiveResult,
    recordResearchResult,
    openHistoryItem,
    deleteHistoryItem,
    clearHistory,
    savedResultIds,
    toggleSaveResult,
    savedPapers,
    toggleSavePaper,
    savedDatasets,
    saveDataset,
    removeDataset,
    savedCharts,
    saveChart,
    removeChart,
    totalSavedCount,
    settings,
    updateSettings,
    resetSettings,
  };
}

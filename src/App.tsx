import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClimateWorkspace } from './components/ClimateWorkspace';
import { HistoryView, SavedView } from './components/CollectionViews';
import { HomeView } from './components/HomeView';
import { OpeningSplash } from './components/OpeningSplash';
import { ReferenceWorkspace } from './components/ReferenceWorkspace';
import { SettingsView } from './components/SettingsView';
import { Sidebar, TopBar } from './components/Sidebar';
import { SpaceWorkspace } from './components/SpaceWorkspace';
import { UniversalResearchView } from './components/UniversalResearchView';
import { useSciVisionStore } from './hooks/useSciVisionStore';
import { checkBackendHealth, runUniversalResearch } from './services/api';

export default function App() {
  const store = useSciVisionStore();
  const [showSplash, setShowSplash] = useState(() => store.settings.showOpeningAnimation);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [homeQuery, setHomeQuery] = useState('');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);
  const researchRequestIdRef = useRef(0);
  const researchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    checkBackendHealth(store.settings.externalFastApiUrl, controller.signal)
      .then(() => {
        if (active) setBackendHealthy(true);
      })
      .catch((err) => {
        if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
          setBackendHealthy(false);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [store.settings.externalFastApiUrl]);

  useEffect(() => {
    return () => {
      researchAbortRef.current?.abort();
    };
  }, []);

  const { navigate: storeNavigate, recordResearchResult, settings: storeSettings } = store;

  const handleRunResearch = useCallback(
    async (query: string) => {
      const cleaned = query.trim();
      if (!cleaned) return;
      researchAbortRef.current?.abort();
      const controller = new AbortController();
      researchAbortRef.current = controller;
      const requestId = ++researchRequestIdRef.current;
      storeNavigate('research');
      setResearchLoading(true);
      setResearchError(null);
      try {
        const result = await runUniversalResearch(cleaned, storeSettings, controller.signal);
        if (requestId !== researchRequestIdRef.current) return;
        recordResearchResult(result);
        setBackendHealthy(true);
      } catch (err) {
        if (
          requestId !== researchRequestIdRef.current ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        setResearchError(
          err instanceof Error
            ? err.message
            : 'Unable to complete scientific research request.'
        );
      } finally {
        if (requestId === researchRequestIdRef.current) {
          setResearchLoading(false);
        }
      }
    },
    [storeNavigate, recordResearchResult, storeSettings]
  );

  const savedPaperIds = useMemo(
    () => new Set(store.savedPapers.map((p) => p.id)),
    [store.savedPapers]
  );

  const savedChartIds = useMemo(
    () => new Set(store.savedCharts.map((c) => c.id)),
    [store.savedCharts]
  );

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      history: store.history,
      savedResultIds: store.savedResultIds,
      savedPapers: store.savedPapers,
      savedDatasets: store.savedDatasets,
      savedCharts: store.savedCharts,
      settings: store.settings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scivision-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex min-h-screen bg-dark-surface text-dark-on-surface">
      {showSplash && <OpeningSplash onComplete={() => setShowSplash(false)} />}

      <Sidebar
        workspace={store.workspace}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        savedCount={store.totalSavedCount}
        historyCount={store.history.length}
        onNavigate={store.navigate}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNewInvestigation={() => {
          store.setActiveResult(null);
          setResearchError(null);
          store.navigate('research');
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          workspace={store.workspace}
          backendHealthy={backendHealthy}
          onOpenMobile={() => setMobileMenuOpen(true)}
          onNavigate={store.navigate}
        />

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pt-6 sm:px-6 lg:px-8">
          {store.workspace === 'home' && (
            <HomeView
              query={homeQuery}
              onQueryChange={setHomeQuery}
              onRunResearch={(q) => void handleRunResearch(q)}
              onNavigate={store.navigate}
              history={store.history}
              savedResultIds={store.savedResultIds}
              onOpenHistoryItem={store.openHistoryItem}
            />
          )}

          {store.workspace === 'research' && (
            <UniversalResearchView
              result={store.activeResult}
              loading={researchLoading}
              error={researchError}
              isResultSaved={
                store.activeResult
                  ? store.savedResultIds.includes(store.activeResult.id)
                  : false
              }
              savedPaperIds={savedPaperIds}
              savedChartIds={savedChartIds}
              defaultCitationFormat={store.settings.defaultCitationFormat}
              onRunQuery={(q) => void handleRunResearch(q)}
              onToggleSaveResult={store.toggleSaveResult}
              onToggleSavePaper={store.toggleSavePaper}
              onSaveDataset={store.saveDataset}
              onSaveChart={store.saveChart}
            />
          )}

          {store.workspace === 'climate' && (
            <ClimateWorkspace
              externalFastApiUrl={store.settings.externalFastApiUrl}
              onSaveDataset={store.saveDataset}
              onSaveChart={store.saveChart}
            />
          )}

          {store.workspace === 'space' && (
            <SpaceWorkspace
              externalFastApiUrl={store.settings.externalFastApiUrl}
              onSaveDataset={store.saveDataset}
              onSaveChart={store.saveChart}
            />
          )}

          {store.workspace === 'reference' && (
            <ReferenceWorkspace
              externalFastApiUrl={store.settings.externalFastApiUrl}
              savedPaperIds={savedPaperIds}
              onToggleSavePaper={store.toggleSavePaper}
            />
          )}

          {store.workspace === 'history' && (
            <HistoryView
              history={store.history}
              savedResultIds={store.savedResultIds}
              onOpenItem={store.openHistoryItem}
              onToggleSave={store.toggleSaveResult}
              onDeleteItem={store.deleteHistoryItem}
              onClearAll={store.clearHistory}
            />
          )}

          {store.workspace === 'saved' && (
            <SavedView
              history={store.history}
              savedResultIds={store.savedResultIds}
              savedPapers={store.savedPapers}
              savedDatasets={store.savedDatasets}
              savedCharts={store.savedCharts}
              onOpenResult={store.openHistoryItem}
              onToggleSaveResult={store.toggleSaveResult}
              onToggleSavePaper={store.toggleSavePaper}
              onRemoveDataset={store.removeDataset}
              onRemoveChart={store.removeChart}
            />
          )}

          {store.workspace === 'settings' && (
            <SettingsView
              settings={store.settings}
              onUpdateSettings={store.updateSettings}
              onResetSettings={store.resetSettings}
              onReplaySplash={() => setShowSplash(true)}
              onExportBackup={handleExportBackup}
              onClearHistory={store.clearHistory}
              onHealthChange={setBackendHealthy}
            />
          )}
        </main>
      </div>
    </div>
  );
}

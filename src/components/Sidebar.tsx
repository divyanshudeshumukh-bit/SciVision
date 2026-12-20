import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Globe2,
  History,
  Home,
  Menu,
  PlusCircle,
  Settings,
  Thermometer,
  X,
} from 'lucide-react';
import type { WorkspaceId } from '../types/scivision';

interface SidebarProps {
  workspace: WorkspaceId;
  collapsed: boolean;
  mobileOpen: boolean;
  savedCount: number;
  historyCount: number;
  onNavigate: (id: WorkspaceId) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onNewInvestigation: () => void;
}

const NAV_ITEMS: {
  id: WorkspaceId;
  index: string;
  label: string;
  icon: typeof Home;
}[] = [
  { id: 'home', index: '01', label: 'Home', icon: Home },
  { id: 'research', index: '02', label: 'Universal Research', icon: FlaskConical },
  { id: 'climate', index: '03', label: 'Climate Research', icon: Thermometer },
  { id: 'space', index: '04', label: 'Space Research', icon: Globe2 },
  { id: 'reference', index: '05', label: 'Reference Research', icon: BookOpen },
  { id: 'history', index: '06', label: 'Research History', icon: History },
  { id: 'saved', index: '07', label: 'Saved Research', icon: Bookmark },
  { id: 'settings', index: '08', label: 'Settings', icon: Settings },
];

export function SciVisionMark() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <circle
        cx="20"
        cy="20"
        r="14"
        stroke="#22D3EE"
        strokeWidth="1.5"
        strokeDasharray="3.5 3"
      />
      <ellipse
        cx="20"
        cy="20"
        rx="16"
        ry="6.5"
        transform="rotate(-26 20 20)"
        stroke="#14B8A6"
        strokeWidth="1.35"
      />
      <circle cx="20" cy="20" r="3.6" fill="#22D3EE" />
      <circle cx="31" cy="11" r="2.1" fill="#10B981" />
    </svg>
  );
}

export function Sidebar({
  workspace,
  collapsed,
  mobileOpen,
  savedCount,
  historyCount,
  onNavigate,
  onToggleCollapse,
  onCloseMobile,
  onNewInvestigation,
}: SidebarProps) {
  const handleSelect = (id: WorkspaceId) => {
    onNavigate(id);
    onCloseMobile();
  };

  const renderContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col justify-between">
      <div className="flex flex-col gap-5 p-3">
        {/* Brand */}
        <div
          className={`flex items-center border-b border-dark-outline-variant/80 pb-4 ${
            isCompact ? 'justify-center' : 'justify-between px-1'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelect('home')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
            title="SciVision — Explore. Visualise. Understand."
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-dark-primary/30 bg-dark-surface-container">
              <SciVisionMark />
            </div>
            {!isCompact && (
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="font-title text-[15px] font-semibold leading-none tracking-tight text-dark-on-surface">
                    SciVision
                  </span>
                  <span className="font-mono text-[9px] tracking-widest text-dark-primary">
                    SV
                  </span>
                </div>
                <span className="mt-1 font-label text-[10px] leading-none text-dark-on-surface-variant">
                  Explore. Visualise. Understand.
                </span>
              </div>
            )}
          </button>

          {!isCompact && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* New Research CTA */}
        <button
          type="button"
          onClick={() => {
            onNewInvestigation();
            onCloseMobile();
          }}
          title="New Research"
          className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-dark-primary/60 bg-dark-primary/12 font-label text-[12px] font-semibold text-dark-primary transition-colors hover:bg-dark-primary hover:text-dark-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
            isCompact ? 'h-9 w-9 self-center' : 'w-full px-3 py-2'
          }`}
        >
          <PlusCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {!isCompact && <span>New Research</span>}
        </button>

        {/* Primary 8 Indexed Navigation Items */}
        <nav aria-label="Main navigation" className="flex flex-col">
          {!isCompact && (
            <div className="mb-1.5 px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-dark-on-surface-variant/70">
              Workspaces
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            {NAV_ITEMS.slice(0, 5).map(({ id, index, label, icon: Icon }) => {
              const active = workspace === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelect(id)}
                  title={isCompact ? label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`group relative flex items-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
                    isCompact
                      ? 'mx-auto h-9 w-9 justify-center rounded-md'
                      : 'w-full justify-between rounded-r-md px-2.5 py-2'
                  } ${
                    active
                      ? 'bg-dark-surface-container text-dark-on-surface'
                      : 'text-dark-on-surface-variant hover:bg-dark-surface-container/50 hover:text-dark-on-surface'
                  }`}
                >
                  {active && !isCompact && (
                    <span
                      className="absolute top-1.5 bottom-1.5 left-0 w-[2px] bg-dark-primary"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-2.5 overflow-hidden">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active
                          ? 'text-dark-primary'
                          : 'text-dark-on-surface-variant group-hover:text-dark-on-surface'
                      }`}
                      aria-hidden="true"
                    />
                    {!isCompact && (
                      <span className="truncate whitespace-nowrap font-label text-[12.5px] font-medium">
                        {label}
                      </span>
                    )}
                  </span>
                  {!isCompact && (
                    <span
                      className={`font-mono text-[9.5px] tabular-nums ${
                        active ? 'text-dark-primary' : 'text-dark-on-surface-variant/45'
                      }`}
                    >
                      {index}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="my-3 border-t border-dark-outline-variant/70" />

          {!isCompact && (
            <div className="mb-1.5 px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-dark-on-surface-variant/70">
              Archive & System
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            {NAV_ITEMS.slice(5).map(({ id, index, label, icon: Icon }) => {
              const active = workspace === id;
              const metaCount =
                id === 'saved' ? savedCount : id === 'history' ? historyCount : null;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelect(id)}
                  title={isCompact ? label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`group relative flex items-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
                    isCompact
                      ? 'mx-auto h-9 w-9 justify-center rounded-md'
                      : 'w-full justify-between rounded-r-md px-2.5 py-2'
                  } ${
                    active
                      ? 'bg-dark-surface-container text-dark-on-surface'
                      : 'text-dark-on-surface-variant hover:bg-dark-surface-container/50 hover:text-dark-on-surface'
                  }`}
                >
                  {active && !isCompact && (
                    <span
                      className="absolute top-1.5 bottom-1.5 left-0 w-[2px] bg-dark-primary"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-2.5 overflow-hidden">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active
                          ? 'text-dark-primary'
                          : 'text-dark-on-surface-variant group-hover:text-dark-on-surface'
                      }`}
                      aria-hidden="true"
                    />
                    {!isCompact && (
                      <span className="truncate whitespace-nowrap font-label text-[12.5px] font-medium">
                        {label}
                      </span>
                    )}
                  </span>
                  {!isCompact && (
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        metaCount !== null && metaCount > 0
                          ? 'text-dark-secondary'
                          : 'text-dark-on-surface-variant/45'
                      }`}
                    >
                      {metaCount !== null && metaCount > 0 ? metaCount : index}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Bottom Collapse Toggle (Desktop) */}
      <div className="hidden border-t border-dark-outline-variant/80 p-3 lg:block">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`flex items-center rounded-md py-1.5 text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container hover:text-dark-on-surface ${
            isCompact ? 'mx-auto w-9 justify-center' : 'w-full justify-between px-2.5'
          }`}
        >
          {!isCompact && (
            <span className="font-mono text-[10px] uppercase tracking-wider">Collapse</span>
          )}
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-dark-outline-variant bg-dark-surface-container-lowest transition-[width] duration-200 lg:sticky lg:top-0 lg:block lg:h-screen ${
          collapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        {renderContent(collapsed)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 h-full w-72 max-w-[82vw] border-r border-dark-outline-variant bg-dark-surface-container-lowest">
            {renderContent(false)}
          </aside>
        </div>
      )}
    </>
  );
}

interface TopBarProps {
  workspace: WorkspaceId;
  backendHealthy: boolean | null;
  onOpenMobile: () => void;
  onNavigate: (id: WorkspaceId) => void;
}

const WORKSPACE_LABELS: Record<WorkspaceId, string> = {
  home: 'Observatory Home',
  research: 'Universal Research',
  climate: 'Climate & Earth Observation',
  space: 'Space Research Observatory',
  reference: 'Scholarly Reference Index',
  history: 'Research History',
  saved: 'Saved Evidence Archive',
  settings: 'System Diagnostics',
};

export function TopBar({
  workspace,
  backendHealthy,
  onOpenMobile,
  onNavigate,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center justify-between gap-4 border-b border-dark-outline-variant bg-dark-surface-container-lowest/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:text-dark-on-surface lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="flex min-w-0 items-center gap-2">
          <span className="hidden font-mono text-[10px] tracking-[0.14em] text-dark-primary/80 sm:inline">
            SCIVISION
          </span>
          <span className="hidden font-mono text-[10px] text-dark-outline sm:inline" aria-hidden="true">
            /
          </span>
          <span className="truncate whitespace-nowrap font-mono text-[11px] tracking-wide text-dark-on-surface">
            {WORKSPACE_LABELS[workspace]}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-4">
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="inline-flex items-center gap-2 whitespace-nowrap font-mono text-[10.5px] text-dark-on-surface-variant transition-colors hover:text-dark-on-surface"
          title="View live backend and provider diagnostics"
        >
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              backendHealthy === true
                ? 'bg-success'
                : backendHealthy === false
                ? 'bg-rose-400'
                : 'bg-dark-outline'
            }`}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">
            {backendHealthy === true
              ? 'API Connected'
              : backendHealthy === false
              ? 'API Offline'
              : 'Checking API'}
          </span>
        </button>
      </div>
    </header>
  );
}

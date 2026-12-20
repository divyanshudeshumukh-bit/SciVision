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
  label: string;
  icon: typeof Home;
}[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'research', label: 'Universal Research', icon: FlaskConical },
  { id: 'climate', label: 'Climate Research', icon: Thermometer },
  { id: 'space', label: 'Space Research', icon: Globe2 },
  { id: 'reference', label: 'Reference Research', icon: BookOpen },
  { id: 'history', label: 'Research History', icon: History },
  { id: 'saved', label: 'Saved Research', icon: Bookmark },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function SciVisionMark() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <circle
        cx="20"
        cy="20"
        r="14"
        stroke="#22D3EE"
        strokeWidth="1.6"
        strokeDasharray="4 3"
      />
      <ellipse
        cx="20"
        cy="20"
        rx="16"
        ry="6.5"
        transform="rotate(-26 20 20)"
        stroke="#14B8A6"
        strokeWidth="1.4"
      />
      <circle cx="20" cy="20" r="4" fill="#22D3EE" />
      <circle cx="31" cy="11" r="2.2" fill="#10B981" />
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
          className={`flex items-center ${
            isCompact ? 'justify-center' : 'justify-between px-1'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelect('home')}
            className="flex items-center gap-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary"
            title="SciVision — Explore. Visualise. Understand."
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dark-outline-variant bg-dark-surface-container">
              <SciVisionMark />
            </div>
            {!isCompact && (
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="font-title text-[15px] font-semibold leading-none text-dark-on-surface">
                    SciVision
                  </span>
                  <span className="font-mono text-[10px] text-dark-primary">SV</span>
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface lg:hidden"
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
          className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-dark-primary font-label text-[12px] font-semibold text-dark-on-primary transition-colors hover:bg-dark-secondary hover:text-dark-on-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
            isCompact ? 'h-10 w-10 self-center' : 'w-full px-3 py-2.5'
          }`}
        >
          <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isCompact && <span>New Research</span>}
        </button>

        {/* Primary 8 Navigation Items */}
        <nav aria-label="Main navigation" className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = workspace === id;
            const metaCount =
              id === 'saved'
                ? savedCount
                : id === 'history'
                ? historyCount
                : null;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelect(id)}
                title={isCompact ? label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`group flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary ${
                  isCompact
                    ? 'mx-auto h-10 w-10 justify-center'
                    : 'w-full justify-between px-3 py-2.5'
                } ${
                  active
                    ? 'bg-dark-primary-container/25 text-dark-primary'
                    : 'text-dark-on-surface-variant hover:bg-dark-surface-container hover:text-dark-on-surface'
                }`}
              >
                <span className="flex items-center gap-2.5 overflow-hidden">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-dark-primary' : 'text-dark-on-surface-variant group-hover:text-dark-on-surface'
                    }`}
                    aria-hidden="true"
                  />
                  {!isCompact && (
                    <span className="truncate whitespace-nowrap font-label text-[13px] font-medium">
                      {label}
                    </span>
                  )}
                </span>
                {!isCompact && metaCount !== null && metaCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-dark-on-surface-variant">
                    {metaCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Collapse Toggle (Desktop) */}
      <div className="hidden border-t border-dark-outline-variant p-3 lg:block">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`flex items-center rounded-lg py-2 text-dark-on-surface-variant transition-colors hover:bg-dark-surface-container hover:text-dark-on-surface ${
            isCompact ? 'mx-auto w-10 justify-center' : 'w-full justify-between px-3'
          }`}
        >
          {!isCompact && (
            <span className="font-label text-[12px]">Collapse sidebar</span>
          )}
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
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
          collapsed ? 'w-[72px]' : 'w-64'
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
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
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
  home: 'Scientific Console',
  research: 'Universal Research',
  climate: 'Climate Research',
  space: 'Space Research',
  reference: 'Reference Research',
  history: 'Research History',
  saved: 'Saved Research',
  settings: 'Settings',
};

export function TopBar({
  workspace,
  backendHealthy,
  onOpenMobile,
  onNavigate,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-dark-outline-variant bg-dark-surface-container-lowest/90 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-dark-outline-variant bg-dark-surface-container text-dark-on-surface-variant hover:text-dark-on-surface lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <span className="truncate whitespace-nowrap font-title text-[14px] font-medium text-dark-on-surface">
          {WORKSPACE_LABELS[workspace]}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-4">
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="inline-flex items-center gap-2 whitespace-nowrap font-mono text-[11px] text-dark-on-surface-variant hover:text-dark-on-surface"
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

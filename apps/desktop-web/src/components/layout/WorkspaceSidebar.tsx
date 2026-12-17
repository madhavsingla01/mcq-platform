import CreationNavigation from './CreationNavigation';
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type MouseEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useUIStore } from '../../store/uiStore';
import IconNavigation from '../ui/IconNavigation';
import SidebarResizeHandle from './SidebarResizeHandle';
import { marketplaceNavigation } from '../marketplace/marketplaceNavigationLinks';
import { marketplaceNavigationSelection } from '../marketplace/marketplaceManageRoutes';
import './WorkspaceSidebar.css';
import { WorkspaceSidebarContext as Context, type Section, type WorkspaceContext } from './WorkspaceSidebarContext';
const compactQuery = '(max-width: 1099px)';
function subscribeCompact(notify: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const media = window.matchMedia(compactQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}
const compactSnapshot = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(compactQuery).matches);

export function WorkspaceSidebarProvider({ children, enabled = true, scope }: { children: ReactNode; enabled?: boolean; scope: string }) {
  const collapsed = useUIStore((state: { workspaceSidebarCollapsed: boolean }) => state.workspaceSidebarCollapsed);
  const setCollapsed = useUIStore((state: { setWorkspaceSidebarCollapsed: (value: boolean) => void }) => state.setWorkspaceSidebarCollapsed);
  const compact = useSyncExternalStore(subscribeCompact, compactSnapshot, () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [sections, setSections] = useState<readonly Section[]>([]);
  const [hosts, setHosts] = useState<ReadonlyMap<string, HTMLDivElement>>(() => new Map());
  useEffect(() => { setMobileOpen(false); }, [scope]);
  const register = useCallback((section: Section) => {
    setSections(current => [...current.filter(item => item.id !== section.id), section]);
    return () => setSections(current => current.filter(item => item.id !== section.id || item.scope !== section.scope));
  }, []);
  const setHost = useCallback((id: string, element: HTMLDivElement | null) => {
    setHosts(current => {
      if (current.get(id) === element || (!element && !current.has(id))) return current;
      const next = new Map(current);
      if (element) next.set(id, element); else next.delete(id);
      return next;
    });
  }, []);
  const toggle = useCallback(() => {
    if (compact) setMobileOpen(current => !current); else setCollapsed(!collapsed);
  }, [compact, collapsed, setCollapsed]);
  const onNavigate = useCallback((event: MouseEvent<HTMLElement>) => {
    if (compact && mobileOpen && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
      event.target instanceof Element && event.target.closest('a[href]')) setMobileOpen(false);
  }, [compact, mobileOpen]);
  const onKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.defaultPrevented && compact && mobileOpen) {
      event.preventDefault();
      event.stopPropagation();
      setMobileOpen(false);
      toggleRef.current?.focus();
    }
  }, [compact, mobileOpen]);
  const value = useMemo(() => ({ enabled, scope, collapsed, compact, mobileOpen, toggle, toggleRef, onNavigate, onKeyDown, sections, hosts, register, setHost }),
    [enabled, scope, collapsed, compact, mobileOpen, toggle, onNavigate, onKeyDown, sections, hosts, register, setHost]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useWorkspaceSidebar() { return useContext(Context); }

/** State stays in its page. Only the existing control's DOM is placed in the shared sidebar. */
export function WorkspaceSidebarSection({ title, order = 0, children }: { title: string; order?: number; children: ReactNode }) {
  const context = useWorkspaceSidebar();
  const id = useId();
  const register = context?.register;
  const enabled = context?.enabled;
  const scope = context?.scope ?? '';
  useLayoutEffect(() => {
    if (!enabled || !register) return;
    return register({ id, title, order, scope });
  }, [enabled, register, id, title, order, scope]);
  if (!context?.enabled) return <>{children}</>;
  const host = context.hosts.get(id);
  // Portal events follow their React ancestry, so dismissal belongs at this boundary too.
  return host?.dataset.workspaceScope === scope ? createPortal(
    <div className="workspace-sidebar-portal" onClick={context.onNavigate} onKeyDown={context.onKeyDown}>{children}</div>, host, id) : null;
}

function SectionHost({ section, setHost }: { section: Section; setHost: WorkspaceContext['setHost'] }) {
  const ref = useCallback((element: HTMLDivElement | null) => setHost(section.id, element), [setHost, section.id]);
  return <section className="workspace-sidebar-section" aria-labelledby={`${section.id}-heading`}>
    <h3 id={`${section.id}-heading`}>{section.title}</h3>
    <div ref={ref} data-workspace-scope={section.scope} className="workspace-sidebar-section-body" />
  </section>;
}

export function workspaceArea(pathname: string): { title: string; description: string } {
  if (pathname === '/question-bank') return { title: 'Question bank', description: 'Your reusable questions' };
  if (pathname.startsWith('/result/')) return { title: 'Quiz results', description: 'Review this attempt' };
  if (/^\/(?:challenges?|competitions?)\/[^/]+\/(?:standings|leaderboard)$/.test(pathname)) return { title: 'Contest standings', description: 'This competition' };
  if (/^\/(?:quiz|quizzes)\/[^/]+\/settings/.test(pathname)) return { title: 'Quiz settings', description: 'Configure this quiz' };
  if (pathname.startsWith('/my-quizzes')) return { title: 'My Quizzes', description: 'Manage your quiz library' };
  if (pathname.startsWith('/marketplace')) return { title: 'Marketplace', description: 'Find, collect and publish' };
  if (pathname.startsWith('/studio')) return { title: 'Creator studio', description: 'Understand your content' };
  if (pathname.startsWith('/settings')) return { title: 'Settings', description: 'Make QuizFocus yours' };
  if (pathname.startsWith('/explore') || pathname === '/quizzes') return { title: 'Explore', description: 'Choose your next topic' };
  if (pathname.startsWith('/notifications')) return { title: 'Notifications', description: 'Keep up with your community' };
  if (pathname.startsWith('/challenges')) return { title: 'Competition arena', description: 'Find your next competition' };
  if (/^\/(?:@|profile\/|users\/)/.test(pathname)) return { title: 'Profile', description: 'Content and community' };
  if (pathname.startsWith('/create/upload') || pathname.startsWith('/mapping/')) return { title: 'Universal Import', description: 'Parse, map & stage quiz files' };
  if (pathname.startsWith('/create/challenge')) return { title: 'Challenge Builder', description: 'Build & configure timed challenge' };
  if (pathname.startsWith('/create/manual') || pathname.startsWith('/create/quiz') || /^\/(?:quiz|quizzes)\/[^/]+\/edit/.test(pathname)) return { title: 'Quiz Builder', description: 'Author, organize & preview' };
  if (pathname.startsWith('/create')) return { title: 'Create', description: 'Build something worth learning' };
  return { title: 'Your workspace', description: 'Learn, organize and create' };
}

/** A page without declared controls must never inherit unrelated global shortcuts. */
export function hasWorkspaceControls(pathname: string, sections: readonly Section[], scope: string) {
  return sections.some(section => section.scope === scope) || pathname.startsWith('/marketplace') || /^\/create(?:\/|$)/.test(pathname);
}

export function WorkspaceSidebar({ pathname }: { pathname: string }) {
  const context = useWorkspaceSidebar();
  const bodyId = useId();
  const panelId = useId();
  const width = useUIStore((state: { workspaceSidebarWidth: number }) => state.workspaceSidebarWidth);
  const setWidth = useUIStore((state: { setWorkspaceSidebarWidth: (value: number, persist?: boolean) => void }) => state.setWorkspaceSidebarWidth);
  if (!context?.enabled) return null;
  const { title, description } = workspaceArea(pathname);
  const expanded = context.compact ? context.mobileOpen : !context.collapsed;
  const sections = context.sections.filter(section => section.scope === context.scope)
    .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
  if (!hasWorkspaceControls(pathname, sections, context.scope)) return null;
  return <aside id={panelId} className="workspace-sidebar" aria-label="Workspace sidebar" data-expanded={expanded}
    onClick={context.onNavigate} onKeyDown={context.onKeyDown}>
    <header className="workspace-sidebar-header">
      <div className="workspace-sidebar-heading"><h2>{title}</h2><p>{description}</p></div>
      <button ref={context.toggleRef} type="button" className="workspace-sidebar-toggle" onClick={context.toggle}
        aria-expanded={expanded} aria-controls={bodyId}
        aria-label={expanded ? 'Collapse workspace sidebar' : 'Expand workspace sidebar'}
        title={expanded ? 'Collapse workspace sidebar' : 'Expand workspace sidebar'}>
        {expanded ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
      </button>
    </header>
    <div id={bodyId} className="workspace-sidebar-body" hidden={!expanded}>
      {sections.length ? sections.map(section => <SectionHost key={`${section.scope}:${section.id}`} section={section} setHost={context.setHost} />)
        : pathname.startsWith('/marketplace') ? <section className="workspace-sidebar-section"><h3>Marketplace</h3>
          <IconNavigation label="Marketplace" selectedId={marketplaceNavigationSelection(pathname)} items={marketplaceNavigation.map(({ to, label, icon: Icon }) =>
            ({ id: to, to, label, icon: <Icon /> }))} /></section>
        : <section className="workspace-sidebar-section"><h3>Create</h3>
          <CreationNavigation /></section>}
    </div>
    {expanded && !context.compact && <SidebarResizeHandle label="Workspace sidebar width" controls={panelId}
      width={width} min={200} max={400} defaultWidth={232} onResize={setWidth} />}
  </aside>;
}

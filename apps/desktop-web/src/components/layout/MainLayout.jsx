import { useEffect } from 'react';
import { Outlet, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import MobileTabBar from './MobileTabBar';
import { useUIStore } from '../../store/uiStore';
import { useAuthStore } from '../../store/authStore';
import { useSettingsStore } from '../../store/settingsStore';
import { Spinner } from '../ui';
import { WorkspaceSidebar, WorkspaceSidebarProvider, useWorkspaceSidebar, hasWorkspaceControls } from './WorkspaceSidebar';
import './MainLayout.css';

export default function MainLayout() {
  const { isAuthenticated, isLoading, user } = useAuthStore();
  const contentDensity = useUIStore((s) => s.contentDensity);
  const location = useLocation();
  const navigate = useNavigate();
  const shortcuts = useSettingsStore(state => state.keyboardShortcutsEnabled);

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--space-unit',
      contentDensity === 'compact' ? '0.75rem' : '1rem'
    );
  }, [contentDensity]);

  useEffect(() => {
    if (!shortcuts || !isAuthenticated || isLoading) return;
    const handleKeyDown = (e) => {
      if (!useUIStore.getState().isSearchOpen && e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        if (window.history.length > 1 && location.pathname !== '/explore') navigate(-1);
        else navigate('/explore');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [shortcuts, isAuthenticated, isLoading, location.pathname, navigate]);

  if (isLoading) return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100dvh', background: 'var(--color-bg)' }}>
      <Spinner size={40} />
    </div>
  );
  if (!isAuthenticated) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }

  const isMessages = location.pathname.startsWith('/messages');
  const isChatOpen = /^\/messages\/[^/]+/.test(location.pathname);
  const isSettings = location.pathname.startsWith('/settings');
  const usesOwnPanels = isMessages || /^\/(?:admin|guide|how-it-works)(?:\/|$)/.test(location.pathname) ||
    /^\/(?:quiz|quizzes|challenges?|competitions?)\/[^/]+$/.test(location.pathname);

  return <WorkspaceSidebarProvider enabled={!usesOwnPanels} scope={`${user?._id || user?.id || 'account'}:${location.pathname}`}>
    <WorkspaceLayout isSettings={isSettings} isMessages={isMessages} isChatOpen={isChatOpen} pathname={location.pathname} />
  </WorkspaceSidebarProvider>;
}

function WorkspaceLayout({ isSettings, isMessages, isChatOpen, pathname }) {
  const workspace = useWorkspaceSidebar();
  const appExpanded = useUIStore(state => state.appSidebarExpanded);
  const appWidth = useUIStore(state => state.appSidebarWidth);
  const workspaceWidth = useUIStore(state => state.workspaceSidebarWidth);
  const showWorkspace = workspace?.enabled && hasWorkspaceControls(pathname, workspace.sections, workspace.scope);

  return (
    <div style={{ '--app-rail-width': `${appExpanded ? appWidth : 68}px`, '--workspace-panel-width': `${workspaceWidth}px` }} className={`layout-shell ${isChatOpen ? 'chat-open-shell' : ''} ${showWorkspace ? 'has-workspace-sidebar' : ''} ${showWorkspace && workspace?.collapsed ? 'workspace-sidebar-collapsed' : ''}`}>
      <a href="#workspace-main" className="workspace-skip-link">Skip to main content</a>
      {/* Desktop Sidebar Navigation (Persistent on desktop) */}
      <Sidebar />

      {/* Main Content Area */}
      <div className={`layout-main-area ${isSettings ? 'settings-main-area' : ''} ${isMessages ? 'messages-main-area' : ''} ${isChatOpen ? 'chat-open-layout' : ''}`}>
        <WorkspaceSidebar pathname={pathname} />
        {/* Routed Page Content */}
        <main
          id="workspace-main" tabIndex={-1} aria-labelledby="app-page-title"
          className={`layout-page-content ${isMessages ? 'messages-content-fill' : ''} ${isChatOpen ? 'chat-open-content' : ''} ${
            isSettings ? 'settings-content-fill' : ''
          }`}
        >
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      {!isChatOpen && <MobileTabBar />}
    </div>
  );
}

import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Compass,
  PlusCircle,
  LayoutDashboard,
  Settings,
  LogOut,
  Bell,
  MessageSquare,
  Trophy,
  X,
  ShieldCheck,
  Store,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import SidebarResizeHandle from './SidebarResizeHandle';
import { useAuthStore } from '../../store/authStore';
import { useUIStore } from '../../store/uiStore';
import api from '../../api/axios';
import { messageService } from '../../services/message.service';
import './Sidebar.css';

const phoneQuery = '(max-width: 768px)';
const subscribePhone = notify => {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
const phoneSnapshot = () => typeof window !== 'undefined' && window.matchMedia(phoneQuery).matches;

export default function Sidebar() {
  const { user, logout, isAuthenticated } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [unreadCount, setUnreadCount] = useState(0);
  const [messageCount, setUnreadMessages] = useState(0);
  const unreadMessages = user?.preferences?.notifications?.directMessages === false ? 0 : messageCount;
  const phone = useSyncExternalStore(subscribePhone, phoneSnapshot, () => false);
  const desktopExpanded = useUIStore(state => state.appSidebarExpanded);
  const setDesktopExpanded = useUIStore(state => state.setAppSidebarExpanded);
  const phoneOpen = useUIStore(state => state.sidebarOpen);
  const setPhoneOpen = useUIStore(state => state.setSidebarOpen);
  const isExpanded = phone ? phoneOpen : desktopExpanded;
  const setIsExpanded = phone ? setPhoneOpen : setDesktopExpanded;
  const width = useUIStore(state => state.appSidebarWidth);
  const setWidth = useUIStore(state => state.setAppSidebarWidth);
  const toggleRef = useRef(null);
  const handleNavClick = () => {
    if (window.matchMedia('(max-width: 768px)').matches) setIsExpanded(false);
  };
  useEffect(() => { setPhoneOpen(false); }, [location.pathname, setPhoneOpen]);

  // Synchronize unread notifications and messages badges
  useEffect(() => {
    if (!isAuthenticated) {
      setUnreadCount(0);
      setUnreadMessages(0);
      return;
    }

    if (location.pathname.startsWith('/notifications')) {
      setUnreadCount(0);
    }
    if (location.pathname.startsWith('/messages')) {
      setUnreadMessages(0);
    }

    let isMounted = true;
    const fetchUnreadCounts = async () => {
      try {
        const [notifRes, msgCount] = await Promise.all([
          api.get('/social/notifications/unread-count').catch(() => null),
          messageService.getUnreadCount().catch(() => 0),
        ]);
        if (!isMounted) return;
        if (notifRes?.data?.data?.unreadCount !== undefined) {
          if (!location.pathname.startsWith('/notifications')) {
            setUnreadCount(notifRes.data.data.unreadCount);
          }
        }
        if (msgCount !== undefined) {
          if (!location.pathname.startsWith('/messages')) {
            setUnreadMessages(typeof msgCount === 'number' ? msgCount : (msgCount?.unreadCount || 0));
          }
        }
      } catch {}
    };

    fetchUnreadCounts();
    const interval = setInterval(fetchUnreadCounts, 30000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [isAuthenticated, location.pathname]);

  // Auto-collapse on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        setIsExpanded(false);
        if (document.activeElement?.closest('.app-sidebar')) toggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setIsExpanded]);

  const handleLogout = async () => {
    handleNavClick();
    if (await logout()) navigate('/login');
  };

  const userInitial = (user?.name?.[0] || user?.username?.[0] || 'U').toUpperCase();

  return (
    <>
      {/* Mobile backdrop for drawer overlay */}
      {isExpanded && <div className="sidebar-backdrop" onClick={handleNavClick} />}

      <aside
        className={`app-sidebar ${isExpanded ? 'open' : 'collapsed'}`}
        aria-label="Sidebar navigation" id="app-navigation-sidebar"
      >
        <button ref={toggleRef} type="button" className="app-sidebar-toggle" onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded} aria-controls="app-sidebar-navigation"
          aria-label={isExpanded ? 'Collapse app sidebar' : 'Expand app sidebar'}
          title={isExpanded ? 'Collapse app sidebar' : 'Expand app sidebar'}>
          {isExpanded ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          {isExpanded && <span>Collapse sidebar</span>}
        </button>

        {/* Main Navigation Items (Always visible as icon rail when closed) */}
        <nav className="sidebar-nav" id="app-sidebar-navigation">
          {/* 1. Dashboard */}
          <NavLink
            to="/dashboard"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <LayoutDashboard size={20} strokeWidth={2} />
            </div>
            <span className="sidebar-nav-label">Dashboard</span>
            <span className="sidebar-tooltip" aria-hidden="true">Dashboard</span>
          </NavLink>

          {/* 2. Explore Quizzes */}
          <NavLink
            to="/explore"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <Compass size={20} strokeWidth={2} />
            </div>
            <span className="sidebar-nav-label">Explore Quizzes</span>
            <span className="sidebar-tooltip" aria-hidden="true">Explore Quizzes</span>
          </NavLink>

          {/* Marketplace Navigation Item */}
          <NavLink
            to="/marketplace"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <Store size={20} strokeWidth={2} />
            </div>
            <span className="sidebar-nav-label">Marketplace</span>
            <span className="sidebar-tooltip" aria-hidden="true">Marketplace</span>
          </NavLink>

          {/* 3. Competitions / Arena */}
          <NavLink
            to="/challenges"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <Trophy size={20} strokeWidth={2} />
            </div>
            <span className="sidebar-nav-label">Competitions / Arena</span>
            <span className="sidebar-tooltip" aria-hidden="true">Competitions / Arena</span>
          </NavLink>

          {/* 4. Create Quiz */}
          <NavLink
            to="/create"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <PlusCircle size={20} strokeWidth={2} />
            </div>
            <span className="sidebar-nav-label">Create</span>
            <span className="sidebar-tooltip" aria-hidden="true">Create</span>
          </NavLink>

          {/* 4. Messages */}
          <NavLink
            to="/messages"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <MessageSquare size={20} strokeWidth={2} />
              {unreadMessages > 0 && (
                <span className="sidebar-rail-badge">
                  {unreadMessages > 9 ? '9+' : unreadMessages}
                </span>
              )}
            </div>
            <span className="sidebar-nav-label">Messages</span>
            {unreadMessages > 0 && <span className="sidebar-badge">{unreadMessages}</span>}
            <span className="sidebar-tooltip" aria-hidden="true">
              Messages {unreadMessages > 0 ? `(${unreadMessages})` : ''}
            </span>
          </NavLink>

          {/* 5. Notifications */}
          <NavLink
            to="/notifications"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <Bell size={20} strokeWidth={2} />
              {unreadCount > 0 && (
                <span className="sidebar-rail-badge">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </div>
            <span className="sidebar-nav-label">Notifications</span>
            {unreadCount > 0 && <span className="sidebar-badge">{unreadCount}</span>}
            <span className="sidebar-tooltip" aria-hidden="true">
              Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
            </span>
          </NavLink>

          {/* 6. Settings */}
          <NavLink
            to="/settings"
            className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            onClick={handleNavClick}
          >
            <div className="nav-item-icon-wrap">
              <Settings size={20} strokeWidth={2} />
            </div>
            <span className="sidebar-nav-label">Settings</span>
            <span className="sidebar-tooltip" aria-hidden="true">Settings</span>
          </NavLink>

          {/* 7. Admin Control Center (Admins only) */}
          {user?.role === 'admin' && (
            <NavLink
              to="/admin"
              className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
              onClick={handleNavClick}
            >
              <div className="nav-item-icon-wrap">
                <ShieldCheck size={20} strokeWidth={2} color="#ff4500" />
              </div>
              <span className="sidebar-nav-label" style={{ fontWeight: 600, color: '#ff4500' }}>Admin Panel</span>
              <span className="sidebar-tooltip" aria-hidden="true">Admin Panel</span>
            </NavLink>
          )}
        </nav>

        {/* Bottom: User Card & Logout (Always visible in collapsed rail) */}
        <div className="sidebar-footer">
          <div className="sidebar-user-card">
            {user?.username ? (
              <Link
                to={`/@${user.username}`}
                className="sidebar-user-info"
                onClick={handleNavClick}
              >
                <div className="sidebar-avatar-wrap">
                  {user?.avatar ? (
                    <img
                      src={user.avatar}
                      alt={user.name || user.username}
                      className="sidebar-avatar"
                      loading="lazy"
                      decoding="async"
                      width="34"
                      height="34"
                    />
                  ) : (
                    <div className="sidebar-avatar-placeholder">{userInitial}</div>
                  )}
                </div>
                <div className="sidebar-user-text">
                  <strong>{user?.name || user?.username}</strong>
                  <small>@{user?.username || 'member'}</small>
                </div>
                <span className="sidebar-tooltip">Profile (@{user?.username})</span>
              </Link>
            ) : (
              <div className="sidebar-user-info">
                <div className="sidebar-avatar-placeholder">{userInitial}</div>
                <div className="sidebar-user-text">
                  <strong>{user?.name || 'User'}</strong>
                </div>
              </div>
            )}

            <button
              type="button"
              className="sidebar-logout-btn"
              onClick={handleLogout}
              title="Log out"
              aria-label="Log out"
            >
              <LogOut size={17} />
              <span className="sidebar-tooltip">Log out</span>
            </button>
          </div>
        </div>
        {isExpanded && <SidebarResizeHandle label="App sidebar width" controls="app-navigation-sidebar"
          width={width} min={200} max={320} defaultWidth={216} onResize={setWidth} />}
      </aside>
    </>
  );
}

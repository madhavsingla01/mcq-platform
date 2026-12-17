import React from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Layers,
  ShieldAlert,
  FileText,
  Activity,
  ArrowUpRight,
  ShieldCheck,
  Store,
  Palette,
} from 'lucide-react';
import { useAdminPermissions } from './AdminAccess';
import { useAuthStore } from '../../store/authStore';
import './AdminLayout.css';

export default function AdminLayout() {
  const { user } = useAuthStore();
  const permissions = useAdminPermissions();

  const navItems = [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/admin/theme-manager', label: 'Theme Manager', icon: Palette, permissions: ['manage_settings'] },
    { to: '/admin/users', label: 'Users & Roles', icon: Users, permissions: ['manage_users'] },
    { to: '/admin/content', label: 'Quizzes & Challenges', icon: Layers, permissions: ['manage_content'] },
    { to: '/admin/marketplace', label: 'Marketplace', icon: Store, permissions: ['manage_content', 'manage_users'] },
    { to: '/admin/seller-applications', label: 'Seller Applications', icon: ShieldCheck, permissions: ['manage_users'] },
    { to: '/admin/reports', label: 'Moderation Queue', icon: ShieldAlert, permissions: ['manage_reports'] },
    { to: '/admin/audit-logs', label: 'Audit Trail', icon: FileText, permissions: ['view_audit_logs'] },
    { to: '/admin/system', label: 'System Health', icon: Activity, permissions: ['system_health'] },
  ];

  return (
    <div className="admin-shell">
      {/* Sticky Topbar */}
      <div className="admin-topbar" role="group" aria-label="Control Center actions">
        <div className="admin-topbar-left">
          <Link to="/admin" className="admin-logo-mark">
            <div className="admin-logo-badge">Q</div>
            <span className="admin-logo-title">QuizFocus</span>
          </Link>
          <span className="admin-control-pill">Control Center</span>
        </div>

        <div className="admin-topbar-right">
          <div className="admin-user-pill">
            <span className="admin-live-dot" title="Administrative access verified" />
            <ShieldCheck size={16} color="var(--admin-accent)" />
            <span>{user?.name || user?.username || 'Administrator'}</span>
            <span style={{ color: 'var(--admin-text-subtle)' }}>({permissions.includes('*') ? 'Administrator' : 'Scoped access'})</span>
          </div>

          <Link to="/dashboard" className="admin-exit-btn">
            <span>Exit to App</span>
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>

      {/* Main Body */}
      <div className="admin-body">
        {/* Left Sidebar */}
        <aside className="admin-sidebar">
          <nav className="admin-nav-group" aria-label="Control Center">
            <div className="admin-nav-header">Management</div>
            {navItems.filter(item => !item.permissions || permissions.includes('*') || item.permissions.some(permission => permissions.includes(permission))).map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `admin-nav-item ${isActive ? 'active' : ''}`
                  }
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </aside>

        {/* Content View */}
        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

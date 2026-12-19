import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Globe,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { formatRelative } from '../utils/format';

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [failures, setFailures] = useState([]);

  useEffect(() => {
    let active = true;
    api
      .get('/dashboard/recent-activity', { params: { status: 'failed', limit: 5 } })
      .then((res) => {
        if (active) setFailures(res.data?.data?.activity || []);
      })
      .catch(() => {
        // Silent background fetch
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/monitors?search=${encodeURIComponent(q)}` : '/monitors');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="app-shell">
      <div
        className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Link
            to="/dashboard"
            style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'inherit', textDecoration: 'none' }}
            onClick={() => setSidebarOpen(false)}
          >
            <span className="brand-mark">
              <Activity size={18} strokeWidth={2.5} />
            </span>
            <span>AutoPing</span>
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-icon mobile-menu-btn"
            style={{ marginLeft: 'auto' }}
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <NavLink
            to="/dashboard"
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <LayoutDashboard size={18} />
            Dashboard
          </NavLink>
          <NavLink
            to="/monitors"
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <Globe size={18} />
            My Websites
          </NavLink>
          <NavLink
            to="/history"
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <History size={18} />
            Monitoring History
          </NavLink>
          <NavLink
            to="/settings"
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            onClick={() => setSidebarOpen(false)}
          >
            <Settings size={18} />
            Settings
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <button type="button" className="nav-item" onClick={handleLogout}>
            <LogOut size={18} />
            Logout
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-ghost btn-icon mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={20} />
            </button>

            <form className="search-box" onSubmit={handleSearchSubmit}>
              <Search size={16} />
              <input
                type="search"
                className="input"
                placeholder="Search websites or endpoints…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search monitors"
              />
            </form>
          </div>

          <div className="topbar-right">
            <div className="notification-wrap">
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Recent failure notifications"
              >
                <Bell size={19} />
                {failures.length > 0 && <span className="notification-dot" />}
              </button>

              {notifOpen && (
                <div className="notification-popover">
                  <div
                    style={{
                      padding: '12px 14px',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>Recent Alerts</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      style={{ padding: 2 }}
                      onClick={() => setNotifOpen(false)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {failures.length === 0 ? (
                    <div style={{ padding: 20, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
                      No recent failed pings.
                    </div>
                  ) : (
                    <div>
                      {failures.map((item) => (
                        <div
                          key={item.id}
                          style={{
                            padding: '10px 14px',
                            borderBottom: '1px solid var(--border)',
                            fontSize: 12.5,
                          }}
                        >
                          <div style={{ fontWeight: 600, color: 'var(--danger)' }}>
                            {item.monitorName}
                          </div>
                          <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                            {item.errorMessage || item.status}
                          </div>
                          <div style={{ color: 'var(--text-subtle)', marginTop: 2 }}>
                            {formatRelative(item.checkedAt)}
                          </div>
                        </div>
                      ))}
                      <div style={{ padding: 8, textAlign: 'center' }}>
                        <Link
                          to="/history?status=failed"
                          style={{ fontSize: 12.5, fontWeight: 500 }}
                          onClick={() => setNotifOpen(false)}
                        >
                          View all failure logs
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <Link to="/settings" className="user-pill" style={{ textDecoration: 'none' }}>
              <span className="user-avatar">{initials}</span>
              <span className="user-pill-name" style={{ fontSize: 13, fontWeight: 500 }}>
                {user?.name || 'Account'}
              </span>
            </Link>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

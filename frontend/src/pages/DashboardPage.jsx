import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CheckCircle2,
  Clock,
  Globe,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Timer,
  XCircle,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { MonitorStatusBadge, PingResultBadge } from '../components/StatusBadge';
import { ResponseTimeChart } from '../components/ResponseTimeChart';
import { StatsGridSkeleton, TableSkeleton } from '../components/Skeleton';
import {
  formatDateTime,
  formatLatency,
  formatRelative,
  formatScheduleWindow,
  formatUptime,
} from '../utils/format';

const RANGE_OPTIONS = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
];

export function DashboardPage() {
  const { user } = useAuth();
  const [range, setRange] = useState('24h');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [stats, setStats] = useState(null);
  const [monitors, setMonitors] = useState([]);
  const [activity, setActivity] = useState([]);
  const [series, setSeries] = useState([]);

  const fetchDashboard = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');

      try {
        const [statsRes, monitorsRes, activityRes, seriesRes] = await Promise.all([
          api.get('/dashboard/stats', { params: { range } }),
          api.get('/monitors'),
          api.get('/dashboard/recent-activity', { params: { limit: 8 } }),
          api.get('/dashboard/response-times', { params: { range } }),
        ]);

        setStats(statsRes.data.data);
        setMonitors(monitorsRes.data.data.monitors || []);
        setActivity(activityRes.data.data.activity || []);
        setSeries(seriesRes.data.data.series || []);
      } catch (err) {
        setError(getApiErrorMessage(err, 'Failed to load dashboard data.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range]
  );

  useEffect(() => {
    fetchDashboard(false);
  }, [fetchDashboard]);

  const monitorCounts = stats?.monitors || { total: 0, enabled: 0, disabled: 0, up: 0, down: 0 };
  const pingStats = stats?.pings || {
    totalChecks: 0,
    successfulChecks: 0,
    failedChecks: 0,
    uptimePercentage: null,
    avgResponseTime: null,
  };
  const nextMonitor = stats?.nextScheduledMonitor;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Welcome back, {user?.name?.split(' ')[0] || 'there'}</h1>
          <p className="page-description">
            Real-time overview of your websites, scheduled health checks, and latency metrics.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="tab-group" role="tablist" aria-label="Metrics time range">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`tab-btn ${range === opt.value ? 'active' : ''}`}
                onClick={() => setRange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => fetchDashboard(true)}
            disabled={refreshing}
          >
            <RefreshCw size={15} />
            Refresh
          </button>

          <Link to="/monitors/new" className="btn btn-primary btn-sm">
            <Plus size={16} />
            Add Website
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {/* Primary KPI cards */}
      {loading ? (
        <StatsGridSkeleton count={4} />
      ) : (
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Registered Websites</span>
              <span className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
                <Globe size={18} />
              </span>
            </div>
            <div className="stat-value">{monitorCounts.total}</div>
            <div className="stat-meta">
              {monitorCounts.enabled} enabled · {monitorCounts.disabled} disabled
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Overall Uptime ({range})</span>
              <span className="stat-icon" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
                <Activity size={18} />
              </span>
            </div>
            <div className="stat-value">{formatUptime(pingStats.uptimePercentage)}</div>
            <div className="stat-meta">
              {pingStats.totalChecks === 0
                ? 'No checks executed yet'
                : `${pingStats.successfulChecks} of ${pingStats.totalChecks} checks passed`}
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Successful / Failed ({range})</span>
              <span className="stat-icon" style={{ background: 'var(--info-bg)', color: 'var(--info)' }}>
                <CheckCircle2 size={18} />
              </span>
            </div>
            <div className="stat-value" style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span style={{ color: 'var(--success)' }}>{pingStats.successfulChecks}</span>
              <span style={{ color: 'var(--text-subtle)', fontSize: 18 }}>/</span>
              <span style={{ color: pingStats.failedChecks > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                {pingStats.failedChecks}
              </span>
            </div>
            <div className="stat-meta">
              {monitorCounts.enabled} active · {monitorCounts.disabled} paused monitors
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Avg Response Time ({range})</span>
              <span className="stat-icon" style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}>
                <Timer size={18} />
              </span>
            </div>
            <div className="stat-value">{formatLatency(pingStats.avgResponseTime)}</div>
            <div className="stat-meta">
              {pingStats.avgResponseTime === null
                ? 'Awaiting successful checks'
                : 'Average across successful pings'}
            </div>
          </div>
        </div>
      )}

      {/* Next scheduled ping banner */}
      {!loading && nextMonitor && (
        <div
          className="card"
          style={{
            padding: '14px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            background: 'linear-gradient(90deg, #eef2ff 0%, #ffffff 70%)',
            borderColor: 'var(--primary-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Clock size={18} color="var(--primary)" />
            <div style={{ fontSize: 13.5 }}>
              <strong>Next scheduled ping:</strong>{' '}
              <Link to={`/monitors/${nextMonitor.id}`} style={{ fontWeight: 600 }}>
                {nextMonitor.name}
              </Link>{' '}
              <span style={{ color: 'var(--text-secondary)' }}>
                at {formatDateTime(nextMonitor.nextPingAt, nextMonitor.timezone)} ({nextMonitor.timezone})
              </span>
            </div>
          </div>
          <span className="badge badge-info">Every {nextMonitor.intervalMinutes} min</span>
        </div>
      )}

      {/* Empty state if zero websites */}
      {!loading && monitors.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-icon">
              <Globe size={26} />
            </div>
            <h3>No websites registered yet</h3>
            <p>
              Add your first website and health-check endpoint to start automated timezone-aware monitoring.
            </p>
            <Link to="/monitors/new" className="btn btn-primary" style={{ marginTop: 6 }}>
              <Plus size={16} />
              Add Website
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Chart + Recent Activity */}
          <div className="dashboard-main-grid">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Response Time Overview</h2>
                  <p className="card-subtitle">Average latency of successful pings ({range})</p>
                </div>
              </div>
              <div className="card-body">
                {loading ? (
                  <div className="skeleton" style={{ height: 260 }} />
                ) : (
                  <ResponseTimeChart
                    data={series}
                    timeKey="timestamp"
                    valueKey="avgResponseTime"
                    range={range}
                    height={260}
                  />
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Recent Activity</h2>
                  <p className="card-subtitle">Latest executed health checks</p>
                </div>
                <Link to="/history" style={{ fontSize: 13, fontWeight: 500 }}>
                  View all
                </Link>
              </div>
              {loading ? (
                <TableSkeleton rows={4} cols={3} />
              ) : activity.length === 0 ? (
                <div className="empty-state" style={{ padding: '36px 20px' }}>
                  <p>No monitoring checks recorded yet. Ensure the background worker is running.</p>
                </div>
              ) : (
                <div className="activity-list">
                  {activity.map((item) => (
                    <div key={item.id} className="activity-item">
                      <div className="activity-left">
                        {item.status === 'success' ? (
                          <CheckCircle2 size={17} color="var(--success)" style={{ flexShrink: 0 }} />
                        ) : (
                          <XCircle size={17} color="var(--danger)" style={{ flexShrink: 0 }} />
                        )}
                        <div className="activity-info">
                          <div className="activity-title">
                            {item.monitorId ? (
                              <Link to={`/monitors/${item.monitorId}`} style={{ color: 'inherit' }}>
                                {item.monitorName}
                              </Link>
                            ) : (
                              item.monitorName
                            )}
                          </div>
                          <div className="activity-sub">
                            {item.statusCode ? `HTTP ${item.statusCode}` : item.errorMessage || item.status} ·{' '}
                            {formatRelative(item.checkedAt)}
                          </div>
                        </div>
                      </div>
                      <div className="activity-right">
                        <PingResultBadge status={item.status} />
                        <div className="activity-sub tabular-nums" style={{ marginTop: 3 }}>
                          {item.responseTime} ms
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Website status overview table */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Website Status Overview</h2>
                <p className="card-subtitle">
                  {monitorCounts.enabled} enabled <PlayCircle size={12} style={{ verticalAlign: -2 }} /> ·{' '}
                  {monitorCounts.disabled} disabled <PauseCircle size={12} style={{ verticalAlign: -2 }} />
                </p>
              </div>
              <Link to="/monitors" style={{ fontSize: 13, fontWeight: 500 }}>
                Manage all
              </Link>
            </div>
            {loading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Website</th>
                      <th>Status</th>
                      <th>Interval &amp; Window</th>
                      <th>Last Response</th>
                      <th>Next Ping</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monitors.slice(0, 6).map((monitor) => (
                      <tr key={monitor._id}>
                        <td>
                          <div className="monitor-name-cell">
                            <Link to={`/monitors/${monitor._id}`} className="monitor-name-link">
                              {monitor.name}
                            </Link>
                            <span className="url-truncate" title={monitor.targetUrl}>
                              {monitor.targetUrl}
                            </span>
                          </div>
                        </td>
                        <td>
                          <MonitorStatusBadge status={monitor.status} enabled={monitor.enabled} />
                        </td>
                        <td>
                          <div style={{ fontWeight: 500 }}>Every {monitor.intervalMinutes} min</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {formatScheduleWindow(monitor.schedule)} ({monitor.schedule?.timezone})
                          </div>
                        </td>
                        <td className="tabular-nums">
                          {monitor.lastPingAt ? (
                            <>
                              <div style={{ fontWeight: 500 }}>
                                {monitor.lastResponseTime !== null ? `${monitor.lastResponseTime} ms` : '—'}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                {formatRelative(monitor.lastPingAt)}
                              </div>
                            </>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>No checks yet</span>
                          )}
                        </td>
                        <td className="tabular-nums">
                          {monitor.enabled && monitor.nextPingAt ? (
                            formatDateTime(monitor.nextPingAt, monitor.schedule?.timezone)
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>Paused</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

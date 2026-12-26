import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  Pause,
  Play,
  RefreshCw,
  Send,
  Timer,
  Trash2,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { MonitorStatusBadge, PingResultBadge } from '../components/StatusBadge';
import { ResponseTimeChart } from '../components/ResponseTimeChart';
import { ConfirmModal } from '../components/ConfirmModal';
import { StatsGridSkeleton, TableSkeleton } from '../components/Skeleton';
import {
  formatDateTime,
  formatLatency,
  formatScheduleWindow,
  formatUptime,
} from '../utils/format';

const RANGE_OPTIONS = [
  { value: '24h', label: 'Last 24h' },
  { value: '7d', label: 'Last 7d' },
  { value: '30d', label: 'Last 30d' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'success', label: 'Successful' },
  { value: 'failed', label: 'Failed' },
];

export function MonitorDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [monitor, setMonitor] = useState(null);
  const [stats, setStats] = useState(null);
  const [series, setSeries] = useState([]);
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  const [range, setRange] = useState('24h');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [loadingMain, setLoadingMain] = useState(true);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [error, setError] = useState('');
  const [toggling, setToggling] = useState(false);
  const [sendingPing, setSendingPing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fetchOverview = useCallback(async () => {
    setLoadingMain(true);
    setError('');
    try {
      const [monRes, statsRes] = await Promise.all([
        api.get(`/monitors/${id}`),
        api.get(`/monitors/${id}/stats`, { params: { range } }),
      ]);
      setMonitor(monRes.data.data.monitor);
      setStats(statsRes.data.data.stats);
      setSeries(statsRes.data.data.responseTimeSeries || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load website monitor.'));
    } finally {
      setLoadingMain(false);
    }
  }, [id, range]);

  const fetchLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await api.get(`/monitors/${id}/logs`, {
        params: {
          status: statusFilter,
          range,
          page,
          limit: 20,
        },
      });
      setLogs(res.data.data.logs || []);
      setPagination(res.data.data.pagination);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load ping history.'));
    } finally {
      setLoadingLogs(false);
    }
  }, [id, statusFilter, range, page, toast]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const handleToggle = async () => {
    if (!monitor) return;
    setToggling(true);
    try {
      const res = await api.patch(`/monitors/${monitor._id}/toggle`, {
        enabled: !monitor.enabled,
      });
      setMonitor(res.data.data.monitor);
      toast.success(res.data.message);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to toggle monitor.'));
    } finally {
      setToggling(false);
    }
  };

  const handleSendPing = async () => {
    if (!monitor) return;
    setSendingPing(true);
    try {
      const res = await api.post(`/monitors/${monitor._id}/ping`);
      const result = res.data.data.result;
      if (result.status === 'success') {
        toast.success(`Ping succeeded with HTTP ${result.statusCode}.`);
      } else {
        toast.error(`Ping failed${result.statusCode ? ` with HTTP ${result.statusCode}` : ''}: ${result.errorMessage || 'No response received.'}`);
      }
      await Promise.all([fetchOverview(), fetchLogs()]);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to send ping.'));
    } finally {
      setSendingPing(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.delete(`/monitors/${id}`);
      toast.success('Monitor deleted successfully.');
      navigate('/monitors', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete monitor.'));
      setDeleting(false);
    }
  };

  const handleRangeChange = (nextRange) => {
    setRange(nextRange);
    setPage(1);
  };

  const handleStatusChange = (nextStatus) => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  if (error && !monitor) {
    return (
      <div className="card card-body">
        <div className="alert alert-error">{error}</div>
        <div style={{ marginTop: 14 }}>
          <Link to="/monitors" className="btn btn-secondary">
            Back to My Websites
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <Link
            to="/monitors"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 8 }}
          >
            <ArrowLeft size={14} /> Back to My Websites
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h1 className="page-title">{monitor?.name || 'Loading monitor…'}</h1>
            {monitor && <MonitorStatusBadge status={monitor.status} enabled={monitor.enabled} />}
          </div>
          {monitor && (
            <p className="page-description" style={{ wordBreak: 'break-all' }}>
              {monitor.method} {monitor.targetUrl}
            </p>
          )}
        </div>

        {monitor && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={sendingPing}
              onClick={handleSendPing}
            >
              {sendingPing ? <span className="spinner spinner-white" style={{ width: 14, height: 14 }} /> : <Send size={14} />}
              {sendingPing ? 'Sending…' : 'Send Ping'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                fetchOverview();
                fetchLogs();
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={toggling}
              onClick={handleToggle}
            >
              {monitor.enabled ? <Pause size={14} /> : <Play size={14} />}
              {monitor.enabled ? 'Pause' : 'Resume'}
            </button>
            <Link to={`/monitors/${monitor._id}/edit`} className="btn btn-secondary btn-sm">
              <Edit2 size={14} /> Edit
            </Link>
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </div>

      {/* Stats */}
      {loadingMain ? (
        <StatsGridSkeleton count={4} />
      ) : (
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Uptime ({range})</span>
              <span className="stat-icon" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
                <Activity size={18} />
              </span>
            </div>
            <div className="stat-value">{formatUptime(stats?.uptimePercentage)}</div>
            <div className="stat-meta">
              {stats?.totalChecks > 0
                ? `${stats.successfulChecks} / ${stats.totalChecks} checks succeeded`
                : 'No ping history yet'}
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Average Latency ({range})</span>
              <span className="stat-icon" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
                <Timer size={18} />
              </span>
            </div>
            <div className="stat-value">{formatLatency(stats?.avgResponseTime)}</div>
            <div className="stat-meta">
              {stats?.minResponseTime !== null && stats?.maxResponseTime !== null
                ? `Min ${stats.minResponseTime} ms · Max ${stats.maxResponseTime} ms`
                : 'Awaiting successful checks'}
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Failed / Timeouts ({range})</span>
              <span className="stat-icon" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                <Activity size={18} />
              </span>
            </div>
            <div className="stat-value">
              {stats?.failedChecks ?? 0}
            </div>
            <div className="stat-meta">
              {stats?.timeoutChecks ?? 0} timeouts · {monitor?.consecutiveFailures ?? 0} consecutive now
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-top">
              <span className="stat-label">Next Scheduled Ping</span>
              <span className="stat-icon" style={{ background: 'var(--info-bg)', color: 'var(--info)' }}>
                <Clock size={18} />
              </span>
            </div>
            <div className="stat-value" style={{ fontSize: 16 }}>
              {monitor?.enabled && monitor?.nextPingAt
                ? formatDateTime(monitor.nextPingAt, monitor.schedule?.timezone)
                : 'Paused'}
            </div>
            <div className="stat-meta">Every {monitor?.intervalMinutes} min · {monitor?.schedule?.timezone}</div>
          </div>
        </div>
      )}

      {/* Configuration details */}
      {monitor && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Monitor Configuration</h2>
          </div>
          <div className="card-body">
            <div className="detail-kv-grid">
              <div className="kv-item">
                <div className="kv-label">Health Endpoint</div>
                <div className="kv-value">{monitor.targetUrl}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Schedule Window</div>
                <div className="kv-value">{formatScheduleWindow(monitor.schedule)}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Timezone</div>
                <div className="kv-value">{monitor.schedule?.timezone}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Last Ping</div>
                <div className="kv-value tabular-nums">
                  {formatDateTime(monitor.lastPingAt, monitor.schedule?.timezone)}
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Last Successful Ping</div>
                <div className="kv-value tabular-nums">
                  {formatDateTime(monitor.lastSuccessAt, monitor.schedule?.timezone)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Response-time chart */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Response Time History</h2>
            <p className="card-subtitle">Actual ping latencies recorded by the worker</p>
          </div>
          <div className="tab-group" role="tablist" aria-label="Time range">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`tab-btn ${range === opt.value ? 'active' : ''}`}
                onClick={() => handleRangeChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="card-body">
          {loadingMain ? (
            <div className="skeleton" style={{ height: 270 }} />
          ) : (
            <ResponseTimeChart
              data={series}
              timeKey="checkedAt"
              valueKey="responseTime"
              range={range}
              height={270}
              emptyMessage="No pings executed in this timeframe yet."
            />
          )}
        </div>
      </div>

      {/* Ping history table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Ping History</h2>
            <p className="card-subtitle">
              {pagination.total} recorded check{pagination.total === 1 ? '' : 's'}
            </p>
          </div>
          <div className="filter-bar">
            <div className="tab-group" role="tablist" aria-label="Filter logs by result">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`tab-btn ${statusFilter === opt.value ? 'active' : ''}`}
                  onClick={() => handleStatusChange(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loadingLogs ? (
          <TableSkeleton rows={6} cols={5} />
        ) : logs.length === 0 ? (
          <div className="empty-state" style={{ padding: '40px 20px' }}>
            <h3>No ping logs found</h3>
            <p>
              {statusFilter !== 'all'
                ? 'No checks match the selected status filter and timeframe.'
                : 'Checks will appear here as soon as the worker executes them inside the active window.'}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Timestamp ({monitor?.schedule?.timezone || 'Local'})</th>
                  <th>Status</th>
                  <th>HTTP Code</th>
                  <th>Response Time</th>
                  <th>Error Message</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log._id}>
                    <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(log.checkedAt, monitor?.schedule?.timezone)}
                    </td>
                    <td>
                      <PingResultBadge status={log.status} />
                    </td>
                    <td className="tabular-nums">
                      {log.statusCode ?? <span style={{ color: 'var(--text-subtle)' }}>—</span>}
                    </td>
                    <td className="tabular-nums">{log.responseTime} ms</td>
                    <td style={{ color: log.errorMessage ? 'var(--danger)' : 'var(--text-subtle)', maxWidth: 340 }}>
                      {log.errorMessage || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination.total > 0 && (
          <div className="pagination-bar">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!pagination.hasPrevPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={15} /> Previous
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!pagination.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight size={15} />
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={deleteOpen}
        title="Delete website monitor?"
        message={`Deleting "${monitor?.name}" will permanently remove this monitor and all its ping logs.`}
        confirmLabel="Delete Monitor"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => !deleting && setDeleteOpen(false)}
      />
    </>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Edit2,
  Eye,
  Globe,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { MonitorStatusBadge } from '../components/StatusBadge';
import { ConfirmModal } from '../components/ConfirmModal';
import { TableSkeleton } from '../components/Skeleton';
import { formatDateTime, formatRelative, formatScheduleWindow } from '../utils/format';

export function MonitorsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const [monitors, setMonitors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState('all');

  const [busyId, setBusyId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadMonitors = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/monitors', {
        params: {
          search: search.trim() || undefined,
          status: statusFilter !== 'all' ? statusFilter : undefined,
        },
      });
      setMonitors(res.data.data.monitors || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load websites.'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null && q !== search) {
      setSearch(q);
    }
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(loadMonitors, 200);
    return () => clearTimeout(timer);
  }, [loadMonitors]);

  const handleToggle = async (monitor) => {
    setBusyId(monitor._id);
    try {
      const res = await api.patch(`/monitors/${monitor._id}/toggle`, {
        enabled: !monitor.enabled,
      });
      const updated = res.data.data.monitor;
      setMonitors((prev) => prev.map((m) => (m._id === updated._id ? updated : m)));
      toast.success(updated.enabled ? `${updated.name} resumed` : `${updated.name} paused`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update monitoring status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/monitors/${deleteTarget._id}`);
      setMonitors((prev) => prev.filter((m) => m._id !== deleteTarget._id));
      toast.success(`${deleteTarget.name} deleted.`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete monitor.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleSearchChange = (value) => {
    setSearch(value);
    if (value.trim()) {
      setSearchParams({ search: value }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">My Websites</h1>
          <p className="page-description">
            Manage all registered websites, health-check endpoints, intervals, and schedules.
          </p>
        </div>
        <Link to="/monitors/new" className="btn btn-primary">
          <Plus size={16} />
          Add Website
        </Link>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="filter-bar" style={{ width: '100%' }}>
            <div className="search-box" style={{ maxWidth: 320, width: '100%' }}>
              <Search size={15} />
              <input
                type="search"
                className="input"
                placeholder="Filter by name or URL…"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
              />
            </div>

            <div className="tab-group" role="tablist" aria-label="Filter monitors by status">
              {[
                { id: 'all', label: 'All' },
                { id: 'enabled', label: 'Enabled' },
                { id: 'disabled', label: 'Disabled' },
                { id: 'up', label: 'Up' },
                { id: 'down', label: 'Down' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`tab-btn ${statusFilter === tab.id ? 'active' : ''}`}
                  onClick={() => setStatusFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div style={{ padding: 16 }}>
            <div className="alert alert-error">{error}</div>
          </div>
        )}

        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : monitors.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Globe size={24} />
            </div>
            <h3>{search || statusFilter !== 'all' ? 'No matching websites' : 'No websites added yet'}</h3>
            <p>
              {search || statusFilter !== 'all'
                ? 'Try clearing your search or status filter.'
                : 'Register your first website to begin scheduled health checks.'}
            </p>
            {!search && statusFilter === 'all' && (
              <Link to="/monitors/new" className="btn btn-primary">
                <Plus size={16} />
                Add Website
              </Link>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Website &amp; Endpoint</th>
                  <th>Status</th>
                  <th>Interval &amp; Schedule</th>
                  <th>Last Ping / Success</th>
                  <th>Next Ping</th>
                  <th>Latency</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {monitors.map((m) => (
                  <tr key={m._id}>
                    <td>
                      <div className="monitor-name-cell">
                        <Link to={`/monitors/${m._id}`} className="monitor-name-link">
                          {m.name}
                        </Link>
                        <span className="url-truncate" title={m.baseUrl}>
                          {m.baseUrl}
                        </span>
                        <span className="url-truncate" title={m.targetUrl} style={{ color: 'var(--primary)' }}>
                          {m.method} {m.targetUrl}
                        </span>
                      </div>
                    </td>
                    <td>
                      <MonitorStatusBadge status={m.status} enabled={m.enabled} />
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>Every {m.intervalMinutes} min</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {formatScheduleWindow(m.schedule)}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-subtle)' }}>
                        {m.schedule?.timezone}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontSize: 12.5 }}>
                        <span style={{ color: 'var(--text-muted)' }}>Last: </span>
                        {m.lastPingAt ? formatRelative(m.lastPingAt) : 'Never'}
                      </div>
                      <div style={{ fontSize: 12.5 }}>
                        <span style={{ color: 'var(--text-muted)' }}>Success: </span>
                        {m.lastSuccessAt ? formatRelative(m.lastSuccessAt) : 'Never'}
                      </div>
                    </td>
                    <td className="tabular-nums" style={{ fontSize: 12.5 }}>
                      {m.enabled && m.nextPingAt ? (
                        formatDateTime(m.nextPingAt, m.schedule?.timezone)
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Paused</span>
                      )}
                    </td>
                    <td className="tabular-nums">
                      {m.lastResponseTime !== null && m.lastResponseTime !== undefined
                        ? `${m.lastResponseTime} ms`
                        : '—'}
                    </td>
                    <td>
                      <div className="actions-cell">
                        <Link
                          to={`/monitors/${m._id}`}
                          className="btn btn-ghost btn-icon"
                          title="View details"
                          aria-label={`View ${m.name}`}
                        >
                          <Eye size={16} />
                        </Link>
                        <Link
                          to={`/monitors/${m._id}/edit`}
                          className="btn btn-ghost btn-icon"
                          title="Edit monitor"
                          aria-label={`Edit ${m.name}`}
                        >
                          <Edit2 size={16} />
                        </Link>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          title={m.enabled ? 'Disable monitoring' : 'Enable monitoring'}
                          aria-label={m.enabled ? `Pause ${m.name}` : `Resume ${m.name}`}
                          disabled={busyId === m._id}
                          onClick={() => handleToggle(m)}
                        >
                          {m.enabled ? <Pause size={16} /> : <Play size={16} color="var(--success)" />}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          title="Delete monitor"
                          aria-label={`Delete ${m.name}`}
                          onClick={() => setDeleteTarget(m)}
                          style={{ color: 'var(--danger)' }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete website monitor?"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? All associated ping history logs will be permanently removed.`}
        confirmLabel="Delete Monitor"
        loading={deleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </>
  );
}

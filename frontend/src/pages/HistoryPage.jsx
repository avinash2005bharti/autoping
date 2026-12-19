import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { History, RefreshCw } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { PingResultBadge } from '../components/StatusBadge';
import { TableSkeleton } from '../components/Skeleton';
import { formatDateTime } from '../utils/format';

export function HistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = searchParams.get('status') || 'all';

  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/dashboard/recent-activity', {
        params: {
          limit: 50,
          status: statusFilter,
        },
      });
      setActivity(res.data.data.activity || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load monitoring history.'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleFilterChange = (val) => {
    setStatusFilter(val);
    if (val === 'all') setSearchParams({}, { replace: true });
    else setSearchParams({ status: val }, { replace: true });
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Monitoring History</h1>
          <p className="page-description">
            Recent automated HTTP checks across all of your registered websites.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadHistory}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="tab-group" role="tablist" aria-label="Filter activity status">
            {[
              { value: 'all', label: 'All' },
              { value: 'success', label: 'Successful' },
              { value: 'failed', label: 'Failed' },
              { value: 'timeout', label: 'Timeouts' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`tab-btn ${statusFilter === opt.value ? 'active' : ''}`}
                onClick={() => handleFilterChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Showing latest {activity.length} events
          </span>
        </div>

        {error && (
          <div style={{ padding: 16 }}>
            <div className="alert alert-error">{error}</div>
          </div>
        )}

        {loading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : activity.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <History size={24} />
            </div>
            <h3>No monitoring events yet</h3>
            <p>
              {statusFilter !== 'all'
                ? 'No events match this status filter.'
                : 'Once the worker executes scheduled checks, every ping result will appear here.'}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Website</th>
                  <th>Status</th>
                  <th>HTTP Code</th>
                  <th>Latency</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {activity.map((item) => (
                  <tr key={item.id}>
                    <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(item.checkedAt)}
                    </td>
                    <td>
                      {item.monitorId ? (
                        <Link to={`/monitors/${item.monitorId}`} className="monitor-name-link">
                          {item.monitorName}
                        </Link>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>{item.monitorName}</span>
                      )}
                    </td>
                    <td>
                      <PingResultBadge status={item.status} />
                    </td>
                    <td className="tabular-nums">{item.statusCode ?? '—'}</td>
                    <td className="tabular-nums">{item.responseTime} ms</td>
                    <td style={{ color: item.errorMessage ? 'var(--danger)' : 'var(--text-subtle)', maxWidth: 320 }}>
                      {item.errorMessage || `${item.method || 'GET'} check passed`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

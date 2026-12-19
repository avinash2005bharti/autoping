import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { MonitorForm } from '../components/MonitorForm';
import { Skeleton } from '../components/Skeleton';

export function EditMonitorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [monitor, setMonitor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get(`/monitors/${id}`)
      .then((res) => {
        if (active) setMonitor(res.data.data.monitor);
      })
      .catch((err) => {
        if (active) setLoadError(getApiErrorMessage(err, 'Monitor not found.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const handleSubmit = async (payload) => {
    setSubmitting(true);
    setApiError('');
    try {
      await api.put(`/monitors/${id}`, payload);
      toast.success('Monitor updated. Worker will pick up changes automatically.');
      navigate(`/monitors/${id}`, { replace: true });
    } catch (err) {
      setApiError(getApiErrorMessage(err, 'Failed to update monitor.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Skeleton width="35%" height={24} />
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={120} />
      </div>
    );
  }

  if (loadError || !monitor) {
    return (
      <div className="card card-body">
        <div className="alert alert-error">{loadError || 'Monitor not found.'}</div>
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
            to={`/monitors/${id}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, marginBottom: 8 }}
          >
            <ArrowLeft size={14} /> Back to {monitor.name}
          </Link>
          <h1 className="page-title">Edit {monitor.name}</h1>
          <p className="page-description">
            Changes take effect immediately and are picked up by the background worker with no restart needed.
          </p>
        </div>
      </div>

      <MonitorForm
        initialValues={monitor}
        submitLabel="Save Changes"
        submitting={submitting}
        apiError={apiError}
        onSubmit={handleSubmit}
        onCancel={() => navigate(`/monitors/${id}`)}
      />
    </>
  );
}

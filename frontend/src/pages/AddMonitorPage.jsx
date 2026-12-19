import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { MonitorForm } from '../components/MonitorForm';

export function AddMonitorPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState('');

  const handleSubmit = async (payload) => {
    setSubmitting(true);
    setApiError('');
    try {
      const res = await api.post('/monitors', payload);
      const created = res.data.data.monitor;
      toast.success(`"${created.name}" added to AutoPing.`);
      navigate(`/monitors/${created._id}`, { replace: true });
    } catch (err) {
      setApiError(getApiErrorMessage(err, 'Failed to create website monitor.'));
    } finally {
      setSubmitting(false);
    }
  };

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
          <h1 className="page-title">Add Website Monitor</h1>
          <p className="page-description">
            Configure the endpoint, ping interval, timezone, and active schedule window.
          </p>
        </div>
      </div>

      <MonitorForm
        submitLabel="Create Monitor"
        submitting={submitting}
        apiError={apiError}
        onSubmit={handleSubmit}
        onCancel={() => navigate('/monitors')}
      />
    </>
  );
}

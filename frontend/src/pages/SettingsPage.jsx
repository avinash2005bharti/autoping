import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Laptop, LogOut, Trash2, User } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { formatDateTime } from '../utils/format';

export function SettingsPage() {
  const { user, updateUser, clearAuth } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  // Profile
  const [name, setName] = useState(user?.name || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Sessions
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(true);

  // Delete account
  const [confirmEmail, setConfirmEmail] = useState('');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await api.get('/auth/sessions');
      setSessions(res.data.data.sessions || []);
    } catch {
      // ignore quietly
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleProfileSave = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await api.put('/auth/profile', { name: name.trim() });
      updateUser(res.data.data.user);
      toast.success('Profile updated successfully.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    try {
      await api.delete(`/auth/sessions/${sessionId}`);
      toast.success('Session revoked.');
      loadSessions();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to revoke session.'));
    }
  };

  const handleSignOutAll = async () => {
    try {
      await api.delete('/auth/sessions');
      clearAuth();
      toast.info('All sessions signed out.');
      navigate('/login', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to sign out all sessions.'));
    }
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    try {
      await api.delete('/auth/account', { data: { confirmEmail: confirmEmail.trim().toLowerCase() } });
      clearAuth();
      toast.success('Your account and all data have been deleted.');
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Confirmation email does not match your account email.'));
      setDeletingAccount(false);
      setDeleteModalOpen(false);
    }
  };

  const emailMatches = confirmEmail.trim().toLowerCase() === (user?.email || '').toLowerCase();

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-description">Manage your profile, active sessions, and account.</p>
        </div>
      </div>

      {/* Profile */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <User size={17} color="var(--primary)" /> Profile Information
          </h2>
        </div>
        <form onSubmit={handleProfileSave} className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="form-grid-2">
            <div className="form-group">
              <label htmlFor="settings-name" className="form-label">Full name</label>
              <input
                id="settings-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="settings-email" className="form-label">Email address</label>
              <input id="settings-email" className="input" value={user?.email || ''} disabled />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className={`badge ${user?.role === 'admin' ? 'badge-info' : 'badge-neutral'}`}>
              Role: {user?.role === 'admin' ? 'Admin' : 'User'}
            </span>
            <span className={`badge ${user?.plan === 'unlimited' ? 'badge-success' : 'badge-neutral'}`}>
              Plan: {user?.plan === 'unlimited' ? 'Unlimited (Full Access)' : (user?.plan || 'Free')}
            </span>
            <span className="badge badge-neutral">Email-only sign-in</span>
          </div>
          <div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={savingProfile}>
              {savingProfile ? 'Saving…' : 'Update Profile'}
            </button>
          </div>
        </form>
      </div>

      {/* Sessions */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Laptop size={17} color="var(--primary)" /> Active Sessions
            </h2>
            <p className="card-subtitle">Manage devices currently authenticated with a refresh cookie.</p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleSignOutAll}>
            <LogOut size={14} /> Sign out all
          </button>
        </div>
        <div className="card-body" style={{ padding: 0 }}>
          {loadingSessions ? (
            <div style={{ padding: 20, color: 'var(--text-muted)' }}>Loading sessions…</div>
          ) : sessions.length === 0 ? (
            <div style={{ padding: 20, color: 'var(--text-muted)' }}>No active sessions found.</div>
          ) : (
            <div className="activity-list">
              {sessions.map((session) => (
                <div key={session.id} className="activity-item">
                  <div className="activity-left">
                    <Laptop size={18} color="var(--text-muted)" />
                    <div className="activity-info">
                      <div className="activity-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{session.userAgent}</span>
                        {session.isCurrent && <span className="badge badge-success">Current</span>}
                      </div>
                      <div className="activity-sub">
                        IP: {session.ipAddress} · Started {formatDateTime(session.createdAt)}
                      </div>
                    </div>
                  </div>
                  {!session.isCurrent && (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => handleRevokeSession(session.id)}
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Danger Zone */}
      <div className="card" style={{ borderColor: 'var(--danger-border)' }}>
        <div className="card-header" style={{ background: 'var(--danger-bg)', borderBottomColor: 'var(--danger-border)' }}>
          <div>
            <h2 className="card-title" style={{ color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Trash2 size={17} /> Danger Zone
            </h2>
            <p className="card-subtitle" style={{ color: '#991b1b' }}>
              Permanently delete your account, all registered websites, and all ping logs.
            </p>
          </div>
        </div>
        <div className="card-body" style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
          <div className="form-group" style={{ flex: 1, minWidth: 240 }}>
            <label htmlFor="delete-email" className="form-label">
              Type your email (<strong>{user?.email}</strong>) to confirm deletion
            </label>
            <input
              id="delete-email"
              type="email"
              className="input"
              placeholder={user?.email || 'your@email.com'}
              value={confirmEmail}
              onChange={(e) => setConfirmEmail(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-danger"
            disabled={!emailMatches}
            onClick={() => setDeleteModalOpen(true)}
          >
            Delete Account
          </button>
        </div>
      </div>

      <ConfirmModal
        open={deleteModalOpen}
        title="Permanently delete your account?"
        message="This action cannot be undone. All your websites, schedules, sessions, and monitoring history will be permanently removed."
        confirmLabel="Yes, Delete Everything"
        loading={deletingAccount}
        onConfirm={handleDeleteAccount}
        onCancel={() => !deletingAccount && setDeleteModalOpen(false)}
      />
    </>
  );
}

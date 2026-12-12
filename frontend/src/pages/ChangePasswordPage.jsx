import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, AlertCircle } from 'lucide-react';
import { changePassword } from '../api';
import { useAuth } from '../contexts/useAuth';

const MIN_LENGTH = 12;

export default function ChangePasswordPage() {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const forced = Boolean(user?.must_change_password);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    if (next.length < MIN_LENGTH) return setError(`New password must be at least ${MIN_LENGTH} characters.`);
    if (next !== confirm) return setError('The new passwords do not match.');
    setSaving(true);
    try {
      await changePassword(current, next);
      await refreshUser();
      navigate('/', { replace: true });
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'Could not change the password.');
    } finally {
      setSaving(false);
    }
  };

  const field = (label, value, setValue, autoComplete) => (
    <label style={{ display: 'block', marginBottom: '1rem' }}>
      <span style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>{label}</span>
      <input
        type="password"
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => setValue(e.target.value)}
        required
        style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)', background: 'rgba(15, 23, 42, 0.5)', color: 'var(--text-main)' }}
      />
    </label>
  );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-main)' }}>
      <form onSubmit={submit} className="glass-card" style={{ width: '100%', maxWidth: 420, padding: '2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <KeyRound size={22} color="var(--primary-cyan)" />
          <h1 style={{ fontSize: '1.3rem', fontWeight: 600, color: 'var(--text-main)' }}>Change password</h1>
        </div>
        {forced && (
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            Your account uses a temporary password. Choose a new one to continue.
          </p>
        )}
        {error && (
          <div className="alert-banner error" role="alert" style={{ marginBottom: '1rem' }}>
            <AlertCircle size={16} /> <span>{error}</span>
          </div>
        )}
        {field(forced ? 'Temporary password' : 'Current password', current, setCurrent, 'current-password')}
        {field(`New password (at least ${MIN_LENGTH} characters)`, next, setNext, 'new-password')}
        {field('Confirm new password', confirm, setConfirm, 'new-password')}
        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}>
          <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 1 }}>
            {saving ? 'Saving…' : 'Change password'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={forced ? logout : () => navigate(-1)}>
            {forced ? 'Sign out' : 'Cancel'}
          </button>
        </div>
      </form>
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { changePassword } from '../../api';
import { useAuth } from '../../contexts/useAuth';
import { Button, Field, Input, Notice } from '../../design-system';
import AuthLayout from './AuthLayout';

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
    if (next.length < MIN_LENGTH) return setError(`The new password must be at least ${MIN_LENGTH} characters.`);
    if (next !== confirm) return setError('The new passwords do not match.');
    setSaving(true);
    try {
      await changePassword(current, next);
      await refreshUser();
      navigate('/home', { replace: true });
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'The password could not be changed. Try again.');
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  return (
    <AuthLayout
      title={forced ? 'Choose a new password' : 'Change password'}
      description={forced ? 'Your account uses a temporary password. Choose a new one to continue.' : undefined}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label={forced ? 'Temporary password' : 'Current password'}>
          <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoFocus />
        </Field>
        <Field label="New password" hint={`At least ${MIN_LENGTH} characters. A short sentence is easy to remember and hard to guess.`}>
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </Field>
        <Field label="Confirm new password">
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        <div className="mt-2 flex gap-2">
          <Button type="button" variant="secondary" onClick={forced ? () => logout() : () => navigate(-1)}>
            {forced ? 'Sign out' : 'Cancel'}
          </Button>
          <Button type="submit" variant="primary" loading={saving} className="flex-1">
            {saving ? 'Saving…' : 'Change password'}
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}

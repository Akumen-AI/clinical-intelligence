import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import apiClient from '../../api/client';
import { useAuth } from '../../contexts/useAuth';
import { Button, Field, Input, Notice } from '../../design-system';
import AuthLayout from './AuthLayout';
import { safeNext } from './safeNext';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();

  const fromState = location.state?.from ? `${location.state.from.pathname}${location.state.from.search || ''}` : null;
  const next = safeNext(params.get('next') || fromState);
  const signedOutIdle = params.get('reason') === 'idle';

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiClient.post('/auth/login', { email, password });
      await login();
      navigate(next, { replace: true });
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'Sign-in failed. Check your email and password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Sign in" description="Use your hospital account.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate={false}>
        {signedOutIdle && !error && (
          <Notice tone="info">You were signed out because there was no activity. Sign in to continue where you left off.</Notice>
        )}
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Email">
          <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <Button type="submit" variant="primary" loading={submitting} className="mt-2 w-full">
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  );
}

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import LoginPage from '../LoginPage';
import { AuthContext } from '../../../contexts/useAuth';
import apiClient from '../../../api/client';

vi.mock('../../../api/client', () => ({ default: { post: vi.fn() } }));

const Where = () => {
  const { pathname, search } = useLocation();
  return <div>At {pathname}{search}</div>;
};

const renderLogin = (url = '/login') => {
  const ctx = { user: null, login: vi.fn().mockResolvedValue(), logout: vi.fn() };
  render(
    <AuthContext.Provider value={ctx}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
  return ctx;
};

describe('LoginPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('signs in and continues into the app', async () => {
    apiClient.post.mockResolvedValue({ data: {} });
    const ctx = renderLogin();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nurse@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-passphrase' } });
    fireEvent.submit(screen.getByLabelText('Email').closest('form'));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/auth/login',
      expect.objectContaining({ email: 'nurse@example.com', password: 'secret-passphrase' })));
    expect(ctx.login).toHaveBeenCalled();
    expect(await screen.findByText('At /home')).toBeInTheDocument();
  });

  it('shows the generic server error and stays on the page', async () => {
    apiClient.post.mockRejectedValue({ response: { data: { detail: 'Incorrect email or password' } } });
    renderLogin();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nurse@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
    fireEvent.submit(screen.getByLabelText('Email').closest('form'));
    expect(await screen.findByText('Incorrect email or password')).toBeInTheDocument();
  });

  const signIn = () => {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nurse@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-passphrase' } });
    fireEvent.submit(screen.getByLabelText('Email').closest('form'));
  };

  it('after an idle sign-out, explains why and returns to the same page', async () => {
    apiClient.post.mockResolvedValue({ data: {} });
    renderLogin('/login?reason=idle&next=%2Fverify%3FdocumentId%3Dd1');
    expect(screen.getByText(/signed out because there was no activity/)).toBeInTheDocument();
    signIn();
    expect(await screen.findByText('At /verify?documentId=d1')).toBeInTheDocument();
  });

  it.each(['//evil.example/x', 'https://evil.example', '/\\evil.example'])('ignores an unsafe next target %s', async (next) => {
    apiClient.post.mockResolvedValue({ data: {} });
    renderLogin(`/login?next=${encodeURIComponent(next)}`);
    signIn();
    expect(await screen.findByText('At /home')).toBeInTheDocument();
  });
});

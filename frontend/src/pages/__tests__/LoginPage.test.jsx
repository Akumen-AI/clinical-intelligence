import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import LoginPage from '../LoginPage';
import { AuthContext } from '../../contexts/useAuth';
import apiClient from '../../api/client';

vi.mock('../../api/client', () => ({ default: { post: vi.fn() } }));

const renderLogin = () => {
  const ctx = { user: null, login: vi.fn().mockResolvedValue(), logout: vi.fn() };
  render(
    <AuthContext.Provider value={ctx}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<div>Home screen</div>} />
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
    expect(await screen.findByText('Home screen')).toBeInTheDocument();
  });

  it('shows the generic server error and stays on the page', async () => {
    apiClient.post.mockRejectedValue({ response: { data: { detail: 'Incorrect email or password' } } });
    renderLogin();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nurse@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
    fireEvent.submit(screen.getByLabelText('Email').closest('form'));
    expect(await screen.findByText('Incorrect email or password')).toBeInTheDocument();
  });
});

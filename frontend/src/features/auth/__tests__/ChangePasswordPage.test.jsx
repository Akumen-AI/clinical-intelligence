import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ChangePasswordPage from '../ChangePasswordPage';
import { AuthContext } from '../../../contexts/useAuth';
import * as api from '../../../api';

vi.mock('../../../api', () => ({ changePassword: vi.fn() }));

const renderPage = (user = { must_change_password: true }) => {
  const ctx = { user, refreshUser: vi.fn().mockResolvedValue(), logout: vi.fn() };
  render(
    <AuthContext.Provider value={ctx}>
      <MemoryRouter><ChangePasswordPage /></MemoryRouter>
    </AuthContext.Provider>
  );
  return ctx;
};

const fill = (current, next, confirm) => {
  const inputs = document.querySelectorAll('input[type="password"]');
  fireEvent.change(inputs[0], { target: { value: current } });
  fireEvent.change(inputs[1], { target: { value: next } });
  fireEvent.change(inputs[2], { target: { value: confirm } });
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
};

describe('ChangePasswordPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('explains a forced change', () => {
    renderPage();
    expect(screen.getByText(/uses a temporary password/i)).toBeInTheDocument();
  });

  it('validates length and confirmation locally', async () => {
    renderPage();
    fill('temp', 'short', 'short');
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 12');
    fill('temp', 'a-long-enough-pass', 'different-pass-123');
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match');
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('submits and refreshes the session user', async () => {
    api.changePassword.mockResolvedValue({});
    const ctx = renderPage();
    fill('temp-password', 'a-long-enough-pass', 'a-long-enough-pass');
    await waitFor(() => expect(api.changePassword).toHaveBeenCalledWith('temp-password', 'a-long-enough-pass'));
    expect(ctx.refreshUser).toHaveBeenCalled();
  });

  it('shows the server policy message', async () => {
    api.changePassword.mockRejectedValue({ response: { data: { detail: 'Password is too common.' } } });
    renderPage();
    fill('temp-password', 'password1234', 'password1234');
    expect(await screen.findByRole('alert')).toHaveTextContent('too common');
  });
});

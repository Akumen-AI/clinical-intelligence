import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AuthProvider } from '../../contexts/AuthContext';
import { IDLE_TIMEOUT_MS, IDLE_WARNING_MS } from '../../contexts/idle';
import SessionGuard from '../SessionGuard';
import apiClient from '../../api/client';

vi.mock('../../api/client', () => ({
  default: { get: vi.fn(), post: vi.fn().mockResolvedValue({}) },
  APP_BASE: '/',
  loginPath: () => '/login',
}));

const originalLocation = window.location;

describe('idle sign-out', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    apiClient.get.mockResolvedValue({ data: { id: 'u1', email: 'n@h.org', role: 'nurse' } });
    delete window.location;
    window.location = { ...originalLocation, pathname: '/verify', search: '?documentId=d1', assign: vi.fn() };
  });

  afterEach(() => {
    vi.useRealTimers();
    window.location = originalLocation;
  });

  const mount = async () => {
    render(<AuthProvider><SessionGuard /></AuthProvider>);
    await act(async () => { await Promise.resolve(); });
  };

  it('warns before signing out, and "Stay signed in" keeps the session', async () => {
    await mount();
    act(() => { vi.advanceTimersByTime(IDLE_TIMEOUT_MS - IDLE_WARNING_MS + 10); });
    expect(screen.getByRole('dialog', { name: 'Are you still there?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(IDLE_WARNING_MS + 10); });
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('signs out after the warning and remembers where the user was', async () => {
    await mount();
    await act(async () => { vi.advanceTimersByTime(IDLE_TIMEOUT_MS + 10); });
    expect(apiClient.post).toHaveBeenCalledWith('/auth/logout');
    expect(window.location.assign).toHaveBeenCalledWith('/login?reason=idle&next=%2Fverify%3FdocumentId%3Dd1');
  });
});

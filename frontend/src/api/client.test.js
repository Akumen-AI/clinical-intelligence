import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { handleResponseError, refreshSession, loginPath } from './client';

vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal();
  const instance = Object.assign(vi.fn(), { interceptors: { response: { use: vi.fn() }, request: { use: vi.fn() } } });
  return {
    default: { ...actual.default, create: vi.fn(() => instance), post: vi.fn() },
  };
});

const unauthorized = (url) => ({ config: { url }, response: { status: 401 } });

describe('token refresh', () => {
  beforeEach(() => {
    axios.post.mockReset();
  });

  it('shares a single refresh call between concurrent 401s', async () => {
    let resolveRefresh;
    axios.post.mockReturnValue(new Promise((resolve) => { resolveRefresh = resolve; }));
    const retry = vi.fn().mockResolvedValue({ data: 'ok' });

    const pending = [
      handleResponseError(unauthorized('/documents'), retry),
      handleResponseError(unauthorized('/health'), retry),
      handleResponseError(unauthorized('/review/pending'), retry),
    ];
    resolveRefresh({});
    await Promise.all(pending);

    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post.mock.calls[0][0]).toMatch(/\/auth\/refresh$/);
    expect(retry).toHaveBeenCalledTimes(3);
  });

  it('starts a fresh refresh once the previous one settled', async () => {
    axios.post.mockResolvedValue({});
    await refreshSession();
    await refreshSession();
    expect(axios.post).toHaveBeenCalledTimes(2);
  });

  it('never tries to refresh for auth endpoints', async () => {
    const retry = vi.fn();
    await expect(handleResponseError(unauthorized('/auth/login'), retry)).rejects.toBeTruthy();
    expect(axios.post).not.toHaveBeenCalled();
    expect(retry).not.toHaveBeenCalled();
  });

  it('does not retry a request twice', async () => {
    const retry = vi.fn();
    const err = { config: { url: '/documents', _retry: true }, response: { status: 401 } };
    await expect(handleResponseError(err, retry)).rejects.toBe(err);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('builds the login path from the router base', () => {
    expect(loginPath()).toBe('/login');
  });
});

import axios from 'axios';

// Same-origin by default (Vite dev proxy, nginx, or FastAPI serving the build).
// A full URL can be supplied for deployments with a separate API host.
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

// Router base path ("/" for nginx, "/ui/" when FastAPI serves the build).
export const APP_BASE = import.meta.env.BASE_URL || '/';

export const loginPath = () => `${APP_BASE.replace(/\/$/, '')}/login`;

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  // CSRF double-submit: echo the readable csrf_token cookie on every request
  // (the server checks it on state-changing, cookie-authenticated calls).
  xsrfCookieName: 'csrf_token',
  xsrfHeaderName: 'X-CSRF-Token',
  withXSRFToken: true,
  headers: {
    Accept: 'application/json',
  },
});

// Refresh tokens are single-use (rotation + reuse detection on the server). If several
// requests hit 401 at once they must share ONE refresh call: a second concurrent refresh
// would present an already-rotated token, which the server treats as theft and revokes
// the whole session.
let refreshInFlight = null;

export const refreshSession = () => {
  if (!refreshInFlight) {
    refreshInFlight = axios
      .post(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
};

const isAuthEndpoint = (url = '') =>
  url.includes('/auth/refresh') || url.includes('/auth/login') || url.includes('/auth/logout');

export const handleResponseError = async (error, client = apiClient) => {
  const originalRequest = error.config || {};
  const status = error.response?.status;

  if (status === 401 && !originalRequest._retry && !isAuthEndpoint(originalRequest.url)) {
    originalRequest._retry = true;
    try {
      await refreshSession();
      return client(originalRequest);
    } catch (refreshError) {
      if (!window.location.pathname.endsWith('/login')) {
        window.location.assign(loginPath());
      }
      return Promise.reject(refreshError);
    }
  }
  return Promise.reject(error);
};

apiClient.interceptors.response.use((response) => response, (error) => handleResponseError(error));

export default apiClient;

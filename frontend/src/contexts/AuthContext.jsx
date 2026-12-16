import PropTypes from 'prop-types';
import { useState, useEffect, useCallback, useRef } from 'react';
import { AuthContext } from './useAuth';
import apiClient, { APP_BASE, loginPath } from '../api/client';

// Sign out after this much inactivity (shared workstations on wards), with a warning first.
export const IDLE_TIMEOUT_MS = Number(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES || 30) * 60 * 1000;
export const IDLE_WARNING_MS = Math.min(60 * 1000, IDLE_TIMEOUT_MS / 2);
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'];

// The in-app path (without the router base) to come back to after signing in again.
const currentAppPath = () => {
  const base = APP_BASE.replace(/\/$/, '');
  const path = window.location.pathname.startsWith(base) ? window.location.pathname.slice(base.length) : window.location.pathname;
  return `${path || '/'}${window.location.search}`;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  // Epoch ms when an idle sign-out will happen; set only while the warning is showing.
  const [idleSignOutAt, setIdleSignOutAt] = useState(null);
  const warningRef = useRef(false);

  const fetchUser = useCallback(async () => {
    try {
      const response = await apiClient.get('/auth/me');
      setUser(response.data);
    } catch (e) {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  const login = async () => {
    // The login form already POSTed to /auth/login and got cookies;
    // fetch the profile to populate the app state.
    await fetchUser();
  };

  /** logout() or logout({ reason: 'idle' }); an idle sign-out remembers where the user was. */
  const logout = useCallback(async (options) => {
    const reason = options && typeof options === 'object' && typeof options.reason === 'string' ? options.reason : null;
    try {
      await apiClient.post('/auth/logout');
    } catch (e) {
      console.error('Logout failed', e);
    } finally {
      setUser(null);
      const query = reason === 'idle'
        ? `?${new URLSearchParams({ reason: 'idle', next: currentAppPath() })}`
        : '';
      window.location.assign(`${loginPath()}${query}`);
    }
  }, []);

  // Idle timeout: activity restarts the clock until the warning shows; after that only
  // "Stay signed in" does, so a stray mouse movement cannot hide the warning unread.
  const [activityEpoch, setActivityEpoch] = useState(0);
  const staySignedIn = useCallback(() => {
    warningRef.current = false;
    setIdleSignOutAt(null);
    setActivityEpoch((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let warnTimer;
    let outTimer;
    const arm = () => {
      clearTimeout(warnTimer);
      clearTimeout(outTimer);
      warnTimer = setTimeout(() => {
        warningRef.current = true;
        setIdleSignOutAt(Date.now() + IDLE_WARNING_MS);
      }, IDLE_TIMEOUT_MS - IDLE_WARNING_MS);
      outTimer = setTimeout(() => logout({ reason: 'idle' }), IDLE_TIMEOUT_MS);
    };
    const onActivity = () => { if (!warningRef.current) arm(); };
    arm();
    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));
    return () => {
      clearTimeout(warnTimer);
      clearTimeout(outTimer);
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, onActivity));
    };
  }, [user, logout, activityEpoch]);

  return (
    <AuthContext.Provider value={{ user, login, logout, isLoading, refreshUser: fetchUser, idleSignOutAt, staySignedIn }}>
      {children}
    </AuthContext.Provider>
  );
};

AuthProvider.propTypes = { children: PropTypes.any };

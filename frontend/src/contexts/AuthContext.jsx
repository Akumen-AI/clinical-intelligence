import PropTypes from 'prop-types';
import { useState, useEffect, useCallback } from 'react';
import { AuthContext } from './useAuth';
import apiClient, { loginPath } from '../api/client';

// Sign out after this much inactivity (shared workstations on wards).
const IDLE_TIMEOUT_MS = Number(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES || 30) * 60 * 1000;
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'];

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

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

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch (e) {
      console.error('Logout failed', e);
    } finally {
      setUser(null);
      window.location.assign(loginPath());
    }
  }, []);

  // Idle timeout: any user activity resets the timer.
  useEffect(() => {
    if (!user) return undefined;
    let timer = setTimeout(logout, IDLE_TIMEOUT_MS);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(logout, IDLE_TIMEOUT_MS);
    };
    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, reset, { passive: true }));
    return () => {
      clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, reset));
    };
  }, [user, logout]);

  return (
    <AuthContext.Provider value={{ user, login, logout, isLoading, refreshUser: fetchUser }}>
      {children}
    </AuthContext.Provider>
  );
};

AuthProvider.propTypes = { children: PropTypes.any };

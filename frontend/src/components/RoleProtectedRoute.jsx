import PropTypes from 'prop-types';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/useAuth';
import { getHomePath, hasAccess } from '../utils/rbac';

export const NotAllowed = ({ homePath }) => (
  <div role="alert" style={{ padding: '4rem 2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
    <h1 style={{ fontSize: '1.25rem', color: 'var(--text-main)', marginBottom: '0.5rem' }}>
      This page is not available for your role
    </h1>
    <p style={{ marginBottom: '1.5rem' }}>Ask a hospital administrator if you need access.</p>
    {homePath && <Link to={homePath} style={{ color: 'var(--primary-cyan)' }}>Go to your home page</Link>}
  </div>
);

NotAllowed.propTypes = { homePath: PropTypes.string };

export const RoleProtectedRoute = ({ children, routeKey, routeKeys }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <div style={{ color: 'white', display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--bg-main)' }}>Loading...</div>;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const keysToCheck = routeKeys || (routeKey ? [routeKey] : []);
  const isAllowed = keysToCheck.length === 0 || keysToCheck.some((key) => hasAccess(user.role, key));

  if (!isAllowed) {
    // Send the user to their own home; if that is this page (or they have none), say so
    // instead of redirecting, so a misconfigured role can never loop.
    const homePath = getHomePath(user.role);
    if (homePath && homePath !== location.pathname) {
      return <Navigate to={homePath} replace />;
    }
    return <NotAllowed homePath={null} />;
  }

  return children;
};

RoleProtectedRoute.propTypes = {
  children: PropTypes.any,
  routeKey: PropTypes.any,
  routeKeys: PropTypes.any
};

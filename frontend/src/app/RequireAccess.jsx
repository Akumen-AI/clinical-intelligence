import PropTypes from 'prop-types';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/useAuth';
import { canOpen } from './routes';
import NotAllowed from './NotAllowed';
import PageLoading from './PageLoading';

/**
 * Signed-in gate for everything except the sign-in screen. A temporary password must be
 * changed first; a route the role may not open shows NotAllowed in place (no redirects,
 * so there is nothing to loop).
 */
export default function RequireAccess({ route, children }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <PageLoading fullScreen />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  if (user.must_change_password && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  if (route && !canOpen(user.role, route)) return <NotAllowed />;
  return children;
}

RequireAccess.propTypes = {
  route: PropTypes.shape({ keys: PropTypes.arrayOf(PropTypes.string) }),
  children: PropTypes.node,
};

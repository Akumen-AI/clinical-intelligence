import PropTypes from 'prop-types';
import { Suspense, lazy } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Button, EmptyState } from '../design-system';
import { LEGACY_REDIRECTS, ROUTES } from './routes';
import RequireAccess from './RequireAccess';
import Shell from './Shell';
import LegacyFrame from './LegacyFrame';
import ErrorBoundary from './ErrorBoundary';
import PageLoading from './PageLoading';
import SessionGuard from './SessionGuard';

const LoginPage = lazy(() => import('../features/auth/LoginPage'));
const ChangePasswordPage = lazy(() => import('../features/auth/ChangePasswordPage'));

/** Old URL → new path, keeping ?query and #hash (e.g. /review?documentId=… → /verify?documentId=…). */
const RedirectKeepingQuery = ({ to }) => {
  const { search, hash } = useLocation();
  return <Navigate to={`${to}${search}${hash}`} replace />;
};
RedirectKeepingQuery.propTypes = { to: PropTypes.string.isRequired };

const NotFound = () => (
  <EmptyState
    spacious
    title="This page does not exist"
    action={<Button as={Link} to="/home" variant="primary">Go to Home</Button>}
  >
    The link may be out of date. Use the navigation or search (Ctrl K or ⌘K) to find what you need.
  </EmptyState>
);

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoading fullScreen />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/change-password" element={<RequireAccess><ChangePasswordPage /></RequireAccess>} />
          <Route element={<RequireAccess><Shell /></RequireAccess>}>
            <Route index element={<Navigate to="/home" replace />} />
            {ROUTES.map((route) => {
              const Page = route.Component;
              return (
                <Route
                  key={route.path}
                  path={route.path}
                  element={(
                    <RequireAccess route={route}>
                      {route.legacy ? <LegacyFrame><Page /></LegacyFrame> : <Page />}
                    </RequireAccess>
                  )}
                />
              );
            })}
            {Object.entries(LEGACY_REDIRECTS).map(([from, to]) => (
              <Route key={from} path={from} element={<RedirectKeepingQuery to={to} />} />
            ))}
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
      <SessionGuard />
    </ErrorBoundary>
  );
}

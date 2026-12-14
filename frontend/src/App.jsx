import PropTypes from 'prop-types';
import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { useAuth } from './contexts/useAuth';
import LoginPage from './pages/LoginPage';

// Route-level code splitting: each screen is fetched on first visit.
const UploadPage = lazy(() => import('./pages/UploadPage'));
const ReviewQueuePage = lazy(() => import('./pages/ReviewQueuePage'));
const TimelinePage = lazy(() => import('./pages/TimelinePage'));
const PatientDashboardPage = lazy(() => import('./pages/PatientDashboardPage'));
const PolicyChatbot = lazy(() => import('./components/PolicyChatbot'));
const PatientQAPage = lazy(() => import('./pages/PatientQAPage'));
const PatientsPage = lazy(() => import('./pages/PatientsPage'));
const OperationsDashboardPage = lazy(() => import('./pages/OperationsDashboardPage'));
const NaturalLanguageReportPage = lazy(() => import('./pages/NaturalLanguageReportPage'));
const AdminUsersPage = lazy(() => import('./pages/AdminUsersPage'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'));

const PageFallback = () => (
  <div role="status" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Loading…</div>
);

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Unhandled React Error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-main, #0b0f19)',
          color: 'var(--text-main, #f8fafc)',
          padding: '2rem',
          textAlign: 'center',
          fontFamily: 'Inter, sans-serif'
        }}>
          <h2 style={{ fontSize: '1.5rem', marginBottom: '0.75rem', color: '#f43f5e' }}>Something went wrong rendering the UI</h2>
          <p style={{ color: '#94a3b8', maxWidth: '500px', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
            {this.state.error?.message || 'An unexpected rendering error occurred.'}
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            style={{
              background: '#06b6d4',
              color: '#0b0f19',
              border: 'none',
              borderRadius: '8px',
              padding: '0.6rem 1.25rem',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ErrorBoundary.propTypes = { children: PropTypes.any };

import Layout from './components/Layout';
import { NotAllowed, RoleProtectedRoute } from './components/RoleProtectedRoute';
import { getHomePath, getPatientPath } from './utils/rbac';

const ProtectedRoute = ({ children }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <div style={{ color: 'white', display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--bg-main)' }}>Loading...</div>;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Admin-issued temporary password: nothing else works until it is changed.
  if (user.must_change_password && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  return children;
};

ProtectedRoute.propTypes = { children: PropTypes.any };

// / and unknown URLs → the signed-in role's own landing page.
const HomeRedirect = () => {
  const { user } = useAuth();
  const homePath = getHomePath(user?.role);
  return homePath ? <Navigate to={homePath} replace /> : <NotAllowed />;
};

// /patients/:patientId → the dashboard, or the timeline for roles without the dashboard.
const PatientIndexRedirect = () => {
  const { patientId } = useParams();
  const { user } = useAuth();
  return <Navigate to={getPatientPath(user?.role, patientId)} replace />;
};

function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/change-password" element={
          <ProtectedRoute>
            <ChangePasswordPage />
          </ProtectedRoute>
        } />
        
        {/* Protected routes wrapped in the Layout with Sidebar */}
        <Route path="/" element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }>
          {/* Default route redirect */}
          <Route index element={<HomeRedirect />} />
          
          <Route path="intake" element={
            <RoleProtectedRoute routeKey="intake">
              <UploadPage />
            </RoleProtectedRoute>
          } />
          
          <Route path="review" element={
            <RoleProtectedRoute routeKey="review">
              <ReviewQueuePage />
            </RoleProtectedRoute>
          } />
          
          <Route path="patients" element={
            <RoleProtectedRoute routeKey="patients">
              <PatientsPage />
            </RoleProtectedRoute>
          } />

          <Route path="operations-dashboard" element={
            <RoleProtectedRoute routeKey="dashboards">
              <OperationsDashboardPage />
            </RoleProtectedRoute>
          } />

          <Route path="admin/users" element={
            <RoleProtectedRoute routeKey="admin">
              <AdminUsersPage />
            </RoleProtectedRoute>
          } />

          <Route path="reports" element={
            <RoleProtectedRoute routeKey="reports">
              <NaturalLanguageReportPage />
            </RoleProtectedRoute>
          } />
          
          {/* Patient Details Redirection */}
          <Route path="patients/:patientId" element={<PatientIndexRedirect />} />
          
          <Route path="patients/:patientId/dashboard" element={
            <RoleProtectedRoute routeKey="patientDashboard">
              <PatientDashboardPage />
            </RoleProtectedRoute>
          } />

          <Route path="patients/:patientId/timeline" element={
            <RoleProtectedRoute routeKey="patients">
              <TimelinePage />
            </RoleProtectedRoute>
          } />
          
          <Route path="patients/:patientId/ask" element={
            <RoleProtectedRoute routeKey="patientQA">
              <PatientQAPage />
            </RoleProtectedRoute>
          } />
          
          <Route path="patients/ask" element={
            <RoleProtectedRoute routeKey="patientQA">
              <PatientQAPage />
            </RoleProtectedRoute>
          } />
          

          
          <Route path="policy-assistant" element={
            <RoleProtectedRoute routeKeys={['policyChat', 'policyUpload']}>
              <PolicyChatbot />
            </RoleProtectedRoute>
          } />
          

          
          <Route path="*" element={<HomeRedirect />} />
        </Route>
      </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

export default App;


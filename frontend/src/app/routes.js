/**
 * The single source for routing, navigation and access. The router (AppRoutes), the rail,
 * the ⌘K palette and the access guard all read from here.
 *
 * `keys` are RBAC_MATRIX route keys (src/utils/rbac.js, mirroring backend app/core/rbac.py);
 * a route is open to a role holding ANY of them. `keys: null` = every signed-in role.
 * `legacy: true` marks a pre-redesign page still rendered inside the new shell; each one is
 * replaced in a later phase and the flag disappears with it.
 */
import { lazy } from 'react';
import { BookOpen, ClipboardCheck, FileText, Home, LineChart, Settings, Users } from 'lucide-react';
import { hasAccess } from '../utils/rbac';

const HomePage = lazy(() => import('../features/home/HomePage'));
// Development builds only; production drops the import entirely.
const DesignSystemPage = import.meta.env.DEV ? lazy(() => import('../design-system/DesignSystemPage')) : null;
const ReviewQueuePage = lazy(() => import('../pages/ReviewQueuePage'));
const UploadPage = lazy(() => import('../pages/UploadPage'));
const PatientsPage = lazy(() => import('../pages/PatientsPage'));
const PatientDashboardPage = lazy(() => import('../pages/PatientDashboardPage'));
const TimelinePage = lazy(() => import('../pages/TimelinePage'));
const PatientQAPage = lazy(() => import('../pages/PatientQAPage'));
const OperationsDashboardPage = lazy(() => import('../pages/OperationsDashboardPage'));
const NaturalLanguageReportPage = lazy(() => import('../pages/NaturalLanguageReportPage'));
const PolicyChatbot = lazy(() => import('../components/PolicyChatbot'));
const AdminUsersPage = lazy(() => import('../pages/AdminUsersPage'));

export const ROUTES = [
  { path: '/home', title: 'Home', keys: null, Component: HomePage },
  { path: '/verify', title: 'Verify', keys: ['review'], Component: ReviewQueuePage, legacy: true },
  { path: '/documents', title: 'Documents', keys: ['intake'], Component: UploadPage, legacy: true },
  { path: '/patients', title: 'Patients', keys: ['patients'], Component: PatientsPage, legacy: true },
  { path: '/patients/ask', title: 'Ask about a patient', keys: ['patientQA'], Component: PatientQAPage, legacy: true },
  { path: '/patients/:patientId/dashboard', title: 'Patient', keys: ['patientDashboard'], Component: PatientDashboardPage, legacy: true },
  { path: '/patients/:patientId/timeline', title: 'Patient timeline', keys: ['patients'], Component: TimelinePage, legacy: true },
  { path: '/patients/:patientId/ask', title: 'Ask about this patient', keys: ['patientQA'], Component: PatientQAPage, legacy: true },
  { path: '/insights', title: 'Dashboards', keys: ['dashboards'], Component: OperationsDashboardPage, legacy: true },
  { path: '/insights/reports', title: 'Reports', keys: ['reports'], Component: NaturalLanguageReportPage, legacy: true },
  { path: '/policies', title: 'Policies', keys: ['policyChat', 'policyUpload'], Component: PolicyChatbot, legacy: true },
  { path: '/settings/users', title: 'Users & access', keys: ['admin'], Component: AdminUsersPage, legacy: true },
  // Living reference of tokens and components, for design review. Development builds only.
  ...(import.meta.env.DEV
    ? [{ path: '/_ds', title: 'Design system', keys: null, Component: DesignSystemPage }]
    : []),
];

// Pre-redesign URLs (bookmarks, links inside legacy pages) → new paths. Query strings are kept.
export const LEGACY_REDIRECTS = {
  '/intake': '/documents',
  '/review': '/verify',
  '/operations-dashboard': '/insights',
  '/reports': '/insights/reports',
  '/policy-assistant': '/policies',
  '/admin/users': '/settings/users',
};

/**
 * Rail sections, in order. `paths` are the routes a section groups; the rail links to the
 * first one the role may open, and a section with several shows them as sub-navigation.
 */
export const NAV = [
  { id: 'home', label: 'Home', icon: Home, paths: ['/home'] },
  { id: 'verify', label: 'Verify', icon: ClipboardCheck, paths: ['/verify'], badge: 'verify' },
  { id: 'documents', label: 'Documents', icon: FileText, paths: ['/documents'] },
  { id: 'patients', label: 'Patients', icon: Users, paths: ['/patients'], match: '/patients' },
  { id: 'insights', label: 'Insights', icon: LineChart, paths: ['/insights', '/insights/reports'], match: '/insights' },
  { id: 'policies', label: 'Policies', icon: BookOpen, paths: ['/policies'] },
  { id: 'settings', label: 'Settings', icon: Settings, paths: ['/settings/users'], match: '/settings' },
];

const ROUTE_BY_PATH = Object.fromEntries(ROUTES.map((r) => [r.path, r]));

export const canOpen = (role, route) => !route.keys || route.keys.some((key) => hasAccess(role, key));

export const canOpenPath = (role, path) => {
  const route = ROUTE_BY_PATH[path];
  return Boolean(route && canOpen(role, route));
};

/** The rail for a role: only sections it can open, each linking to its first open route. */
export const navFor = (role) => NAV.flatMap((item) => {
  const open = item.paths.filter((p) => canOpenPath(role, p));
  if (!open.length) return [];
  return [{
    ...item,
    to: open[0],
    sections: open.map((p) => ({ to: p, label: ROUTE_BY_PATH[p].title })),
  }];
});

/** Which rail section a URL belongs to (for the active state and sub-navigation). */
export const navItemForPath = (items, pathname) => items.find((item) => (
  item.match ? pathname === item.match || pathname.startsWith(`${item.match}/`) : item.paths.includes(pathname)
));

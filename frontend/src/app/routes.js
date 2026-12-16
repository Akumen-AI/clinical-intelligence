/**
 * The single source for routing, navigation and access. The router (AppRoutes), the rail,
 * the ⌘K palette and the access guard all read from here.
 *
 * `keys` are RBAC_MATRIX route keys (src/utils/rbac.js, mirroring backend app/core/rbac.py);
 * a route is open to a role holding ANY of them. `keys: null` = every signed-in role.
 */
import { lazy } from 'react';
import {
  BookOpen, ClipboardCheck, FileText, Home, LineChart, ListChecks, Settings, ShieldCheck, Users,
} from 'lucide-react';
import { hasAccess } from '../utils/rbac';

const HomePage = lazy(() => import('../features/home/HomePage'));
// Development builds only; production drops the import entirely.
const DesignSystemPage = import.meta.env.DEV ? lazy(() => import('../design-system/DesignSystemPage')) : null;
const VerifyPage = lazy(() => import('../features/verify/VerifyPage'));
const DocumentsPage = lazy(() => import('../features/documents/DocumentsPage'));
const PatientsPage = lazy(() => import('../features/patients/PatientsPage'));
const PatientWorkspace = lazy(() => import('../features/patients/PatientWorkspace'));
const DashboardsPage = lazy(() => import('../features/insights/DashboardsPage'));
const ReportsPage = lazy(() => import('../features/insights/ReportsPage'));
const SchedulesPage = lazy(() => import('../features/insights/SchedulesPage'));
const PoliciesPage = lazy(() => import('../features/policies/PoliciesPage'));
const DuplicatesPage = lazy(() => import('../features/quality/DuplicatesPage'));
const CompletenessPage = lazy(() => import('../features/quality/CompletenessPage'));
const AuditLogPage = lazy(() => import('../features/compliance/AuditLogPage'));
const CorrectionsPage = lazy(() => import('../features/compliance/CorrectionsPage'));
const UploadLogPage = lazy(() => import('../features/compliance/UploadLogPage'));
const UsersPage = lazy(() => import('../features/settings/UsersPage'));
const ProcessingPage = lazy(() => import('../features/settings/ProcessingPage'));
const SystemPage = lazy(() => import('../features/settings/SystemPage'));

export const ROUTES = [
  { path: '/home', title: 'Home', keys: null, Component: HomePage },
  { path: '/verify', title: 'Verify', keys: ['review'], Component: VerifyPage },
  { path: '/documents', title: 'Documents', keys: ['intake'], Component: DocumentsPage },
  { path: '/patients', title: 'Patients', keys: ['patients'], Component: PatientsPage },
  // One workspace per patient; the tab (timeline, documents, notes, ask) is the last segment.
  { path: '/patients/:patientId', title: 'Patient', keys: ['patients'], Component: PatientWorkspace },
  { path: '/patients/:patientId/:tab', title: 'Patient', keys: ['patients'], Component: PatientWorkspace },
  { path: '/insights', title: 'Dashboards', keys: ['dashboards'], Component: DashboardsPage },
  { path: '/insights/reports', title: 'Reports', keys: ['reports'], Component: ReportsPage },
  { path: '/insights/schedules', title: 'Schedules', keys: ['reports'], Component: SchedulesPage },
  { path: '/policies', title: 'Policies', keys: ['policyChat', 'policyUpload'], Component: PoliciesPage },
  { path: '/quality/duplicates', title: 'Duplicates', keys: ['recordQuality'], Component: DuplicatesPage },
  { path: '/quality/completeness', title: 'Completeness', keys: ['recordQuality'], Component: CompletenessPage },
  { path: '/compliance/audit', title: 'Audit log', keys: ['auditLog'], Component: AuditLogPage },
  { path: '/compliance/corrections', title: 'Correction log', keys: ['correctionLog'], Component: CorrectionsPage },
  { path: '/compliance/uploads', title: 'Upload log', keys: ['uploadLog'], Component: UploadLogPage },
  { path: '/settings/users', title: 'Users & access', keys: ['admin'], Component: UsersPage },
  { path: '/settings/processing', title: 'Processing', keys: ['processingSettings'], Component: ProcessingPage },
  { path: '/settings/system', title: 'System health', keys: ['systemHealth'], Component: SystemPage },
  // Living reference of tokens and components, for design review. Development builds only.
  ...(import.meta.env.DEV
    ? [{ path: '/_ds', title: 'Design system', keys: null, Component: DesignSystemPage }]
    : []),
];

// URLs from before the redesign (bookmarks, shared links) → their new paths. Query strings are kept.
export const OLD_URL_REDIRECTS = {
  '/intake': '/documents',
  '/review': '/verify',
  '/operations-dashboard': '/insights',
  '/reports': '/insights/reports',
  '/policy-assistant': '/policies',
  '/admin/users': '/settings/users',
  // Patient Q&A now lives inside each patient's record.
  '/patients/ask': '/patients',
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
  { id: 'insights', label: 'Insights', icon: LineChart, paths: ['/insights', '/insights/reports', '/insights/schedules'], match: '/insights' },
  { id: 'policies', label: 'Policies', icon: BookOpen, paths: ['/policies'] },
  { id: 'quality', label: 'Record quality', icon: ListChecks, paths: ['/quality/duplicates', '/quality/completeness'], match: '/quality' },
  {
    id: 'compliance', label: 'Compliance', icon: ShieldCheck, paths: ['/compliance/audit', '/compliance/corrections', '/compliance/uploads'], match: '/compliance',
  },
  { id: 'settings', label: 'Settings', icon: Settings, paths: ['/settings/users', '/settings/processing', '/settings/system'], match: '/settings' },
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

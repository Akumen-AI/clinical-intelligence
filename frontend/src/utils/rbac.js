// Route keys → roles allowed in the UI. Mirrors backend app/core/rbac.py RBAC_MATRIX;
// the backend remains the enforcement point, this only hides navigation.
export const RBAC_MATRIX = {
  intake: ['doctor', 'nurse', 'hospital_admin'],
  review: ['doctor', 'nurse', 'hospital_admin'],
  // Claiming, approving and rejecting review items (backend: PATCH /review, claim, approve-all).
  reviewDecide: ['nurse'],
  canonical: ['doctor', 'nurse', 'hospital_admin'],
  patients: ['doctor', 'nurse', 'hospital_admin'],
  patientDashboard: ['doctor', 'hospital_admin'],
  dashboards: ['hospital_admin', 'department_head'],
  policyChat: ['doctor', 'nurse', 'hospital_admin'],
  policyUpload: ['hospital_admin', 'it', 'compliance'],
  patientQA: ['doctor'],
  reports: ['doctor', 'hospital_admin', 'department_head'],
  admin: ['hospital_admin'],
};

export const hasAccess = (role, routeKey) =>
  Boolean(role && RBAC_MATRIX[routeKey]?.includes(String(role).toLowerCase()));

// Each role's landing page: the first of these the role may open. Every role has one,
// so an unauthorized redirect never bounces back to a page it cannot open.
const HOME_ROUTES = [
  ['intake', '/intake'],
  ['dashboards', '/operations-dashboard'],
  ['policyChat', '/policy-assistant'],
  ['policyUpload', '/policy-assistant'],
];

export const getHomePath = (role) =>
  HOME_ROUTES.find(([key]) => hasAccess(role, key))?.[1] ?? null;

// Where a patient link should go: the dashboard for roles that have it, else the timeline.
export const getPatientPath = (role, patientId) =>
  hasAccess(role, 'patientDashboard')
    ? `/patients/${patientId}/dashboard`
    : `/patients/${patientId}/timeline`;

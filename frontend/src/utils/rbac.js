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

export const ROLES = ['nurse', 'doctor', 'hospital_admin', 'department_head', 'compliance', 'it'];

export const ROLE_LABELS = {
  nurse: 'Nurse',
  doctor: 'Doctor',
  hospital_admin: 'Hospital admin',
  department_head: 'Department head',
  compliance: 'Compliance',
  it: 'IT',
};

export const isKnownRole = (role) => ROLES.includes(String(role || '').toLowerCase());

// Every role lands on Home ("My work"), which every signed-in role may open, so an
// unauthorized page can always send the user somewhere that works.
export const getHomePath = (role) => (isKnownRole(role) ? '/home' : null);

// Where a patient link should go: the dashboard for roles that have it, else the timeline.
export const getPatientPath = (role, patientId) =>
  hasAccess(role, 'patientDashboard')
    ? `/patients/${patientId}/dashboard`
    : `/patients/${patientId}/timeline`;

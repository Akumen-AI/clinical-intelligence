// Route keys → roles allowed in the UI. Mirrors backend app/core/rbac.py RBAC_MATRIX;
// the backend remains the enforcement point, this only hides navigation.
export const RBAC_MATRIX = {
  intake: ['doctor', 'nurse', 'hospital_admin'],
  review: ['doctor', 'nurse', 'hospital_admin'],
  // Claiming, approving and rejecting review items (backend: PATCH /review, claim, approve-all).
  reviewDecide: ['nurse'],
  canonical: ['doctor', 'nurse', 'hospital_admin'],
  patients: ['doctor', 'nurse', 'hospital_admin'],
  dashboards: ['hospital_admin', 'department_head'],
  policyChat: ['doctor', 'nurse', 'hospital_admin'],
  policyUpload: ['hospital_admin', 'it', 'compliance'],
  patientQA: ['doctor'],
  reports: ['doctor', 'hospital_admin', 'department_head'],
  admin: ['hospital_admin'],
  // Verification threshold and scanner folder (backend: PUT /review/config/threshold, watched-folder).
  processingSettings: ['hospital_admin'],
  // Service health checks; IT keeps the system running.
  systemHealth: ['hospital_admin', 'it'],
  // Duplicate records and documentation gaps (backend: POST /duplicates/*, GET /completeness/overview).
  recordQuality: ['hospital_admin', 'department_head'],
  // Backend: /audit-log is compliance only; correction and upload logs also admin.
  auditLog: ['compliance'],
  correctionLog: ['hospital_admin', 'compliance'],
  uploadLog: ['hospital_admin', 'compliance'],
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

/** Where a patient link goes: their record, for every role that can open patients. */
export const getPatientPath = (role, patientId) => `/patients/${encodeURIComponent(patientId)}`;

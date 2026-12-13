// Route keys → roles allowed in the UI. Mirrors backend app/core/rbac.py RBAC_MATRIX;
// the backend remains the enforcement point, this only hides navigation.
export const RBAC_MATRIX = {
  intake: ['doctor', 'nurse', 'hospital_admin'],
  review: ['doctor', 'nurse', 'hospital_admin'],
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

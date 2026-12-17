import apiClient, { API_BASE_URL } from './client';

export { API_BASE_URL };

const PAGE_SIZE = 500; // server maximum for skip/limit list endpoints
const MAX_ROWS = 20000; // hard safety cap for "load everything" views

/**
 * Load every row of a skip/limit list endpoint that reports its size in X-Total-Count.
 * Requests pages until the reported total is reached, so lists are never silently
 * truncated at the server's default page size.
 */
export const fetchAllPages = async (path, params = {}, pageSize = PAGE_SIZE) => {
  const rows = [];
  let skip = 0;
  for (;;) {
    const response = await apiClient.get(path, { params: { ...params, skip, limit: pageSize } });
    const page = response.data || [];
    rows.push(...page);
    const total = Number(response.headers?.['x-total-count'] ?? rows.length);
    skip += page.length;
    if (page.length === 0 || skip >= total || rows.length >= MAX_ROWS) break;
  }
  return rows;
};

export const uploadDocuments = async (files) => {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('files', file);
  });

  const response = await apiClient.post('/documents/upload', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return response.data;
};

export const fetchHealth = async () => {
  const response = await apiClient.get('/health');
  return response.data;
};

export const fetchDocuments = async (needsReview = null, documentType = null) => {
  const params = { _t: Date.now() };
  if (needsReview !== null) params.needs_review = needsReview;
  if (documentType) params.document_type = documentType;
  return fetchAllPages('/documents', params);
};

export const fetchDocumentById = async (documentId) => {
  const response = await apiClient.get(`/documents/${documentId}`);
  return response.data;
};

export const fetchDocumentStatus = async (documentId) => {
  const response = await apiClient.get(`/documents/${documentId}/status`, { params: { _t: Date.now() } });
  return response.data;
};

export const deleteDocument = async (documentId) => {
  const response = await apiClient.delete(`/documents/${documentId}`);
  return response.data;
};

export const reprocessDocument = async (documentId) => {
  const response = await apiClient.post(`/documents/${documentId}/reprocess`);
  return response.data;
};

export const deleteAllDocuments = async () => {
  const response = await apiClient.delete('/documents');
  return response.data;
};

/** Upload attempts, newest first. status: ACCEPTED | REJECTED; filename: part of the name. */
export const fetchUploadLogs = async ({ skip = 0, limit = 100, status, filename } = {}) => {
  const params = { skip, limit, ...(status ? { status } : {}), ...(filename ? { filename } : {}) };
  const response = await apiClient.get('/documents/upload-logs', { params });
  return response.data;
};

export const getWatchedFolderConfig = async () => {
  const response = await apiClient.get('/documents/config/watched-folder');
  return response.data;
};

export const updateWatchedFolderConfig = async (path) => {
  const response = await apiClient.put('/documents/config/watched-folder', { path });
  return response.data;
};

export const fetchDocumentFields = async (documentId) => {
  const response = await apiClient.get(`/documents/${documentId}/fields`);
  return response.data;
};

export const extractDocumentFields = async (documentId) => {
  const response = await apiClient.post(`/documents/${documentId}/extract`);
  return response.data;
};

// ── Review Queue ───────────────────────────────────────────────

/**
 * Fetch paginated pending review items.
 * @param {string|null} documentId - optional filter
 * @param {number} page - 1-indexed
 * @param {number} pageSize
 */
export const fetchPendingReviews = async (documentId = null, page = 1, pageSize = 50) => {
  const params = { page, page_size: pageSize };
  if (documentId) params.document_id = documentId;
  const response = await apiClient.get('/review/pending', { params });
  return response.data;
};

/** Every pending review item (all pages), as { items, total }. */
export const fetchAllPendingReviews = async (documentId = null) => {
  const pageSize = 100; // server maximum
  const items = [];
  let page = 1;
  let total = 0;
  for (;;) {
    const data = await fetchPendingReviews(documentId, page, pageSize);
    items.push(...(data.items || []));
    total = data.total ?? items.length;
    if (!data.items?.length || items.length >= total || items.length >= MAX_ROWS) break;
    page += 1;
  }
  return { items, total };
};

/** Claim all pending items of a document for the current reviewer (409 if someone else holds it). */
export const claimDocumentReview = async (documentId) => {
  const response = await apiClient.post(`/review/documents/${documentId}/claim`);
  return response.data;
};

/** Approve every pending item of a claimed document at or above minConfidence. */
export const approveAllDocumentReviews = async (documentId, minConfidence) => {
  const response = await apiClient.post(`/review/documents/${documentId}/approve-all`, { min_confidence: minConfidence });
  return response.data;
};

/**
 * Release a claim while the page is closing. A keepalive fetch survives the unload, where an
 * axios request would be cancelled. Best effort: an unreleased claim still expires on its own.
 */
export const releaseDocumentReviewOnExit = (documentId) => {
  try {
    const csrf = document.cookie.split('; ').find((c) => c.startsWith('csrf_token='))?.slice('csrf_token='.length);
    fetch(`${API_BASE_URL.replace(/\/$/, '')}/review/documents/${encodeURIComponent(documentId)}/claim`, {
      method: 'DELETE',
      keepalive: true,
      credentials: 'include',
      headers: csrf ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {},
    });
  } catch { /* the claim expires after 15 minutes anyway */ }
};

/** Release the current reviewer's claim on a document. */
export const releaseDocumentReview = async (documentId) => {
  const response = await apiClient.delete(`/review/documents/${documentId}/claim`);
  return response.data;
};

/**
 * Fetch enriched context for one pending review item (joins document + bounding box).
 */
export const fetchReviewContext = async (reviewId) => {
  const response = await apiClient.get(`/review/pending/${reviewId}/context`);
  return response.data;
};

/**
 * Submit an accept / reject decision.
 * @param {string} reviewId
 * @param {'approve'|'reject'} action
 * @param {string|null} correctedValue - if set, writes this value to the canonical record
 * @param {string|null} reason - why a value was rejected; recorded in the audit log
 */
export const submitReviewAction = async (reviewId, action, correctedValue = null, reason = null) => {
  const payload = { action };
  if (correctedValue !== null) payload.corrected_value = correctedValue;
  if (reason) payload.reason = reason;
  const response = await apiClient.patch(`/review/pending/${reviewId}`, payload);
  return response.data;
};

/**
 * Returns the URL to stream the document image for a given review item.
 * @param {string} reviewId
 * @param {boolean} fullPage - request the full page instead of cropped region
 */
export const getReviewImageUrl = (reviewId, fullPage = false) => {
  const base = API_BASE_URL.replace(/\/$/, '');
  const qs = new URLSearchParams();
  if (fullPage) qs.append('full_page', 'true');
  const qsStr = qs.toString();
  return `${base}/review/pending/${reviewId}/image${qsStr ? '?' + qsStr : ''}`;
};

export const getDocumentFileUrl = (documentId) => {
  if (!documentId) return null;
  const base = API_BASE_URL.replace(/\/$/, '');
  return `${base}/documents/${documentId}/file`;
};

export const fetchDocumentFileBlob = async (documentId) => {
  const response = await apiClient.get(`/documents/${documentId}/file`, { responseType: 'blob' });
  return response.data;
};

export const fetchReviewImageBlob = async (reviewId, fullPage = false) => {
  const params = fullPage ? { full_page: true } : {};
  const response = await apiClient.get(`/review/pending/${reviewId}/image`, { params, responseType: 'blob' });
  return response.data;
};


export const fetchThresholdConfig = async () => {
  const response = await apiClient.get('/review/config/threshold');
  return response.data;
};

export const updateThresholdConfig = async (threshold) => {
  const response = await apiClient.put('/review/config/threshold', { threshold });
  return response.data;
};

export const linkDocumentToPatient = async (documentId, patientId) => {
  const response = await apiClient.post(`/documents/${documentId}/link-patient`, { patient_id: patientId });
  return response.data;
};

// ── Patient Timeline ───────────────────────────────────────────

export const fetchTimeline = async (patientId = null) => {
  const params = {};
  if (patientId) params.patient_id = patientId;
  const response = await apiClient.get('/timeline', { params });
  return response.data;
};

export const fetchTimelineEvent = async (documentId) => {
  const response = await apiClient.get(`/timeline/${documentId}`);
  return response.data;
};

export const askPatientQuestion = async (patientId, question, conversationId = null) => {
  const payload = { question };
  if (conversationId) payload.conversation_id = conversationId;
  const response = await apiClient.post(`/patients/${patientId}/ask`, payload);
  return response.data;
};

export const fetchPatients = async (search = null) => {
  const params = {};
  if (search) params.search = search;
  return fetchAllPages('/patients', params);
};

/** Register a new patient: { name, dob, sex, mrn }. Doctors and nurses get access to it. */
export const createPatient = async (payload) => (await apiClient.post('/patients', payload)).data;

/** The next free sequential MRN, to suggest when registering a patient. */
export const fetchNextMrn = async () => (await apiClient.get('/patients/next-mrn')).data;

export const fetchPatient = async (patientId) => {
  const response = await apiClient.get(`/patients/${patientId}`);
  return response.data;
};

export const fetchPatientRecords = async (patientId) => {
  const response = await apiClient.get(`/patients/${patientId}/records`);
  return response.data;
};

export const fetchPatientDashboard = async (patientId) => {
  const response = await apiClient.get(`/dashboards/patient/${patientId}`);
  return response.data;
};

/**
 * Story 10.1 — Fetch the proactive context panel for a patient.
 * Returns { medications, allergies, prior_results, history, source }.
 * Diagnoses are intentionally absent from the response (AC-3).
 */
/** Where one value in a patient's record came from: document, location on the page, who verified it. */
export const fetchValueSource = async (patientId, fieldId) =>
  (await apiClient.get(`/patients/${patientId}/sources/${fieldId}`)).data;

/** Page 1 of a document as an image. */
export const fetchDocumentPageBlob = async (documentId) =>
  (await apiClient.get(`/documents/${documentId}/page`, { responseType: 'blob' })).data;

export const fetchContextPanel = async (patientId) => {
  const response = await apiClient.get(`/patients/${patientId}/context-panel`);
  return response.data;
};

// ── Canonical Patient Records ──────────────────────────────────────────────

/**
 * Fetch paginated canonical patient records.
 * @param {Object} params - Query filters
 * @param {string|null} params.document_id
 * @param {string|null} params.patient_id
 * @param {string|null} params.field_name
 * @param {string|null} params.search
 * @param {number} params.page - 1-indexed
 * @param {number} params.page_size
 */
export const fetchCanonicalRecords = async ({
  document_id = null,
  patient_id = null,
  field_name = null,
  search = null,
  page = 1,
  page_size = 50,
} = {}) => {
  const params = { page, page_size };
  if (document_id) params.document_id = document_id;
  if (patient_id) params.patient_id = patient_id;
  if (field_name) params.field_name = field_name;
  if (search) params.search = search;
  const response = await apiClient.get('/canonical-records', { params });
  return response.data;
};

/**
 * Fetch a single canonical record by ID.
 * @param {string} recordId
 */
export const fetchCanonicalRecord = async (recordId) => {
  const response = await apiClient.get(`/canonical-records/${recordId}`);
  return response.data;
};

// ── Account ───────────────────────────────────────────────────

export const changePassword = async (currentPassword, newPassword) => {
  const { data } = await apiClient.post('/auth/change-password', {
    current_password: currentPassword,
    new_password: newPassword,
  });
  return data;
};

// ── User administration (hospital_admin) ──────────────────────────

export const fetchUsers = async ({ search = null, role = null } = {}) => {
  const params = {};
  if (search) params.search = search;
  if (role) params.role = role;
  return fetchAllPages('/admin/users', params);
};

export const createUser = async (payload) => (await apiClient.post('/admin/users', payload)).data;
export const updateUser = async (userId, payload) => (await apiClient.patch(`/admin/users/${userId}`, payload)).data;
export const resetUserPassword = async (userId) => (await apiClient.post(`/admin/users/${userId}/reset-password`)).data;
export const unlockUser = async (userId) => (await apiClient.post(`/admin/users/${userId}/unlock`)).data;
export const grantPatientAccess = async (userId, patientId) =>
  (await apiClient.post(`/admin/users/${userId}/patients/${patientId}`)).data;
export const revokePatientAccess = async (userId, patientId) =>
  (await apiClient.delete(`/admin/users/${userId}/patients/${patientId}`)).data;

// ── Scheduled reports ─────────────────────────────────────────────

export const fetchReportSchedules = async () => (await apiClient.get('/reports/schedules')).data;
export const createReportSchedule = async (payload) => (await apiClient.post('/reports/schedules', payload)).data;
export const updateReportSchedule = async (id, payload) => (await apiClient.patch(`/reports/schedules/${id}`, payload)).data;
export const deleteReportSchedule = async (id) => apiClient.delete(`/reports/schedules/${id}`);
export const runReportScheduleNow = async (id) => (await apiClient.post(`/reports/schedules/${id}/run`)).data;
export const fetchReportRuns = async (scheduleId) =>
  (await apiClient.get('/reports/runs', { params: scheduleId ? { schedule_id: scheduleId } : {} })).data;
export const reportRunFileUrl = (runId) => `${API_BASE_URL.replace(/\/$/, '')}/reports/runs/${runId}/file`;

// ── Notes ──────────────────────────────────────────────

export const saveNote = async (payload) => {
  const { data } = await apiClient.post("/notes", payload);
  return data;
};

export const fetchNotes = async (patientId) => {
  const { data } = await apiClient.get(`/notes/${patientId}`);
  return data;
};

// ── Insights ─────────────────────────────────────────────────────────────────────────────────
/** Dashboard metrics: the whole hospital (no department) or one department. */
export const fetchDashboard = async ({ department, start, end }) => (await apiClient.get(
  department ? '/dashboards/department' : '/dashboards/hospital',
  { params: { ...(department ? { department } : {}), start_date: start, end_date: end } },
)).data;

/** The dashboard as a file (pdf, csv or xlsx). Returns a Blob. */
export const exportDashboard = async ({ format, department, start, end }) => (await apiClient.get('/dashboards/hospital/export', {
  params: { format, department: department || undefined, start_date: start, end_date: end },
  responseType: 'blob',
})).data;

/** A report from a question in plain language. */
export const generateReport = async (nlQuery) => (await apiClient.post('/reports/generate', { nl_query: nlQuery })).data;

/** A report from explicit filters (after a person edited the interpreted plan). */
export const runFilteredReport = async (filters, groupBy = null) =>
  (await apiClient.post('/reports/run', { filters, group_by: groupBy || null })).data;

// ── Policies ─────────────────────────────────────────────────────────────────────────────────
export const askPolicy = async (question) => (await apiClient.post('/policy-chat', { question })).data;
export const fetchPolicyDocuments = async () => (await apiClient.get('/policy-chat/documents')).data;
export const fetchPolicySource = async (filename) =>
  (await apiClient.get(`/policy-chat/source/${encodeURIComponent(filename)}`, { responseType: 'text', transformResponse: (d) => d })).data;
export const reindexPolicies = async () => (await apiClient.post('/policy-chat/reindex')).data;
export const uploadPolicyDocuments = async (files) => {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  return (await apiClient.post('/policy-chat/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
};

// ── Record quality ───────────────────────────────────────────────────────────────────────────
/** Flagged pairs of patient records. status: pending | merged | ignored | '' (all). */
export const fetchDuplicates = async (status = 'pending') => (await apiClient.get('/duplicates', { params: { status } })).data;
export const fetchDuplicate = async (flagId) => (await apiClient.get(`/duplicates/${flagId}`)).data;
export const mergeDuplicate = async (flagId, keepPatientId) =>
  (await apiClient.post(`/duplicates/${flagId}/merge`, { keep_patient_id: keepPatientId })).data;
/** Mark a pair as two different people; the reason is recorded in the audit log. */
export const ignoreDuplicate = async (flagId, reason) =>
  (await apiClient.post(`/duplicates/${flagId}/ignore`, { reason: reason || null })).data;
export const scanDuplicates = async () => (await apiClient.post('/duplicates/scan')).data;

export const fetchChecklists = async () => (await apiClient.get('/completeness/checklists')).data;
export const fetchCompletenessOverview = async (department, complaintType) =>
  (await apiClient.get('/completeness/overview', { params: { department, complaint_type: complaintType } })).data;
export const setCompletenessEnabled = async (department, enabled) =>
  (await apiClient.put('/completeness/settings', { department, enabled })).data;

// ── Compliance ───────────────────────────────────────────────────────────────────────────────
const compact = (params) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));

/** Audit events, newest first. Filters: actor_user_id, action_type, patient_id, start_date, end_date, skip, limit. */
export const fetchAuditEvents = async (params = {}) => (await apiClient.get('/audit-log', { params: compact(params) })).data;
export const fetchAuditActions = async () => (await apiClient.get('/audit-log/actions')).data;
export const fetchAuditActors = async () => (await apiClient.get('/audit-log/actors')).data;

/** Human decisions on extracted values. Filters: action, field_name, start_date, end_date, reviewer_id, exported, skip, limit. */
export const fetchCorrections = async (params = {}) => (await apiClient.get('/correction-logs/', { params: compact(params) })).data;
export const fetchCorrectionSummary = async (params = {}) =>
  (await apiClient.get('/correction-logs/summary', { params: compact(params) })).data;
/** Export corrections not yet exported, as PHI-safe rows; each correction is exported once. */
export const exportCorrectionsForRetraining = async (limit = 1000) =>
  (await apiClient.post('/correction-logs/export/retraining', null, { params: { limit } })).data;

/** Staffed beds for occupancy: { hospital, departments: { name: beds } }. Saving is admin-only and audited. */
export const fetchBedNumbers = async () => (await apiClient.get('/dashboards/beds')).data;
export const saveBedNumbers = async (numbers) => (await apiClient.put('/dashboards/beds', numbers)).data;

export default apiClient;

/**
 * React Query hooks over the existing API functions. Keys live here so a mutation can
 * invalidate exactly what it changed.
 */
import { useQuery } from '@tanstack/react-query';
import apiClient from './client';
import {
  fetchAllPendingReviews, fetchContextPanel, fetchDocumentFields, fetchDocumentPageBlob, fetchDocuments, fetchNotes, fetchPatient,
  fetchPatientRecords, fetchPatients, fetchThresholdConfig, fetchTimeline, fetchUploadLogs, fetchUsers, fetchValueSource,
  getWatchedFolderConfig, fetchDuplicates,
} from './index';

export const queryKeys = {
  reviewQueue: ['review', 'pending'],
  documents: ['documents'],
  patients: (search = '') => ['patients', search],
  dashboardDepartments: ['dashboards', 'departments'],
  departmentDashboard: (department) => ['dashboards', 'department', department],
  auditLog: (limit) => ['audit-log', limit],
  systemHealth: ['health'],
  reviewThreshold: ['review', 'threshold'],
  patient: (id) => ['patient', id],
  patientRecords: (id) => ['patient', id, 'records'],
  timeline: (id) => ['patient', id, 'timeline'],
  notes: (id) => ['patient', id, 'notes'],
  contextPanel: (id) => ['patient', id, 'context'],
  valueSource: (patientId, fieldId) => ['patient', patientId, 'source', fieldId],
  documentPage: (documentId) => ['document', documentId, 'page'],
};

export const useReviewQueue = ({ enabled = true } = {}) => useQuery({
  queryKey: queryKeys.reviewQueue,
  queryFn: () => fetchAllPendingReviews(),
  enabled,
  refetchInterval: 60_000,
});

/**
 * Documents the user may see. With `pollWhile(docs)`, refetches every 3 s while it returns
 * true (e.g. while any document is still being processed), and stops when it does not.
 */
export const useDocuments = ({ enabled = true, pollWhile } = {}) => useQuery({
  queryKey: queryKeys.documents,
  queryFn: () => fetchDocuments(),
  enabled,
  refetchInterval: pollWhile ? (query) => (pollWhile(query.state.data || []) ? 3000 : false) : false,
});

export const useUploadLogs = ({ enabled = true } = {}) => useQuery({
  queryKey: ['documents', 'upload-logs'],
  queryFn: () => fetchUploadLogs(),
  enabled,
});

export const useDocumentFields = (documentId) => useQuery({
  queryKey: ['document', documentId, 'fields'],
  queryFn: () => fetchDocumentFields(documentId),
  enabled: Boolean(documentId),
});

export const usePatients = (search = '', { enabled = true } = {}) => useQuery({
  queryKey: queryKeys.patients(search),
  queryFn: () => fetchPatients(search || null),
  enabled,
});

export const useDashboardDepartments = ({ enabled = true } = {}) => useQuery({
  queryKey: queryKeys.dashboardDepartments,
  queryFn: async () => (await apiClient.get('/dashboards/departments')).data,
  enabled,
  staleTime: 5 * 60_000,
});

export const useDepartmentDashboard = (department, { enabled = true } = {}) => useQuery({
  queryKey: queryKeys.departmentDashboard(department),
  queryFn: async () => (await apiClient.get('/dashboards/department', { params: { department } })).data,
  enabled: enabled && Boolean(department),
});

export const useAuditLog = (limit = 10, { enabled = true } = {}) => useQuery({
  queryKey: queryKeys.auditLog(limit),
  queryFn: async () => (await apiClient.get('/audit-log', { params: { limit } })).data,
  enabled,
});

// Each probe resolves to a status even when it fails, so one down service does not
// hide the others.
const probe = async (path) => {
  try {
    return { ok: true, data: (await apiClient.get(path)).data };
  } catch (error) {
    return { ok: false, data: error.response?.data ?? null };
  }
};

export const useSystemHealth = ({ enabled = true } = {}) => useQuery({
  queryKey: queryKeys.systemHealth,
  queryFn: async () => {
    const [api, database, queue] = await Promise.all([probe('/health'), probe('/health/readiness'), probe('/health/queue')]);
    return { api, database, queue };
  },
  enabled,
  refetchInterval: 60_000,
});

/** The confidence at or above which values skip review (admin-configurable; default 0.8). */
export const useReviewThreshold = ({ enabled = true } = {}) => useQuery({
  queryKey: queryKeys.reviewThreshold,
  queryFn: fetchThresholdConfig,
  enabled,
  staleTime: 10 * 60_000,
});

export const usePatient = (id) => useQuery({ queryKey: queryKeys.patient(id), queryFn: () => fetchPatient(id), enabled: Boolean(id) });

export const usePatientRecords = (id) => useQuery({
  queryKey: queryKeys.patientRecords(id), queryFn: () => fetchPatientRecords(id), enabled: Boolean(id),
});

export const useTimeline = (id, { enabled = true } = {}) => useQuery({
  queryKey: queryKeys.timeline(id), queryFn: () => fetchTimeline(id), enabled: enabled && Boolean(id),
});

export const useNotes = (id, { enabled = true } = {}) => useQuery({
  queryKey: queryKeys.notes(id), queryFn: () => fetchNotes(id), enabled: enabled && Boolean(id),
});

export const useContextPanel = (id, { enabled = true } = {}) => useQuery({
  queryKey: queryKeys.contextPanel(id), queryFn: () => fetchContextPanel(id), enabled: enabled && Boolean(id),
});

export const useValueSource = (patientId, fieldId) => useQuery({
  queryKey: queryKeys.valueSource(patientId, fieldId),
  queryFn: () => fetchValueSource(patientId, fieldId),
  enabled: Boolean(patientId && fieldId),
  staleTime: 5 * 60_000,
});

export const useDocumentPage = (documentId) => useQuery({
  queryKey: queryKeys.documentPage(documentId),
  queryFn: () => fetchDocumentPageBlob(documentId),
  enabled: Boolean(documentId),
  staleTime: Infinity,
  retry: 1,
});

export const useUsers = (search = '', role = '') => useQuery({
  queryKey: ['admin', 'users', search, role],
  queryFn: () => fetchUsers({ search: search || null, role: role || null }),
});

export const useWatchedFolder = ({ enabled = true } = {}) => useQuery({
  queryKey: ['config', 'watched-folder'],
  queryFn: getWatchedFolderConfig,
  enabled,
});

/** Duplicate pairs waiting for a decision (scoped by the server to patients the user may read). */
export const usePendingDuplicates = ({ enabled = true } = {}) => useQuery({
  queryKey: ['duplicates', 'list', 'pending'],
  queryFn: () => fetchDuplicates('pending'),
  enabled,
});

/** Where document AI runs: local model, and whether content may go to Gemini (admin, IT). */
export const useAiRouting = ({ enabled = true } = {}) => useQuery({
  queryKey: ['health', 'ai'],
  queryFn: async () => (await apiClient.get('/health/ai')).data,
  enabled,
  refetchInterval: 60_000,
});

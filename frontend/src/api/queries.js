/**
 * React Query hooks over the existing API functions. Keys live here so a mutation can
 * invalidate exactly what it changed.
 */
import { useQuery } from '@tanstack/react-query';
import apiClient from './client';
import { fetchAllPendingReviews, fetchDocuments, fetchPatients, fetchThresholdConfig } from './index';

export const queryKeys = {
  reviewQueue: ['review', 'pending'],
  documents: ['documents'],
  patients: (search = '') => ['patients', search],
  dashboardDepartments: ['dashboards', 'departments'],
  departmentDashboard: (department) => ['dashboards', 'department', department],
  auditLog: (limit) => ['audit-log', limit],
  systemHealth: ['health'],
  reviewThreshold: ['review', 'threshold'],
};

export const useReviewQueue = ({ enabled = true } = {}) => useQuery({
  queryKey: queryKeys.reviewQueue,
  queryFn: () => fetchAllPendingReviews(),
  enabled,
  refetchInterval: 60_000,
});

export const useDocuments = ({ enabled = true } = {}) => useQuery({
  queryKey: queryKeys.documents,
  queryFn: () => fetchDocuments(),
  enabled,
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

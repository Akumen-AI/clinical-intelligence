import { describe, it, expect } from 'vitest';
import { RBAC_MATRIX, getHomePath, getPatientPath, hasAccess } from './rbac';

const ROLES = ['nurse', 'doctor', 'hospital_admin', 'department_head', 'compliance', 'it'];
const ROUTE_KEY_FOR_PATH = {
  '/intake': ['intake'],
  '/operations-dashboard': ['dashboards'],
  '/policy-assistant': ['policyChat', 'policyUpload'],
};

describe('getHomePath', () => {
  it.each(ROLES)('gives %s a home page that role may open (no redirect loop)', (role) => {
    const home = getHomePath(role);
    expect(home).toBeTruthy();
    expect(ROUTE_KEY_FOR_PATH[home].some((key) => RBAC_MATRIX[key].includes(role))).toBe(true);
  });

  it('lands each role where its work is', () => {
    expect(getHomePath('nurse')).toBe('/intake');
    expect(getHomePath('department_head')).toBe('/operations-dashboard');
    expect(getHomePath('compliance')).toBe('/policy-assistant');
    expect(getHomePath('it')).toBe('/policy-assistant');
  });

  it('is case-insensitive and safe for unknown roles', () => {
    expect(getHomePath('NURSE')).toBe('/intake');
    expect(getHomePath('visitor')).toBeNull();
    expect(getHomePath(undefined)).toBeNull();
  });
});

describe('getPatientPath', () => {
  it('sends nurses to the timeline, which they may open', () => {
    expect(getPatientPath('nurse', 'p1')).toBe('/patients/p1/timeline');
    expect(hasAccess('nurse', 'patients')).toBe(true);
  });

  it('sends doctors and admins to the dashboard', () => {
    expect(getPatientPath('doctor', 'p1')).toBe('/patients/p1/dashboard');
    expect(getPatientPath('hospital_admin', 'p1')).toBe('/patients/p1/dashboard');
  });
});

describe('reviewDecide', () => {
  it('is nurse-only, matching the backend', () => {
    expect(ROLES.filter((r) => hasAccess(r, 'reviewDecide'))).toEqual(['nurse']);
  });
});

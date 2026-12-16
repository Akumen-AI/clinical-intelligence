import { describe, it, expect } from 'vitest';
import { getHomePath, getPatientPath, hasAccess } from './rbac';

const ROLES = ['nurse', 'doctor', 'hospital_admin', 'department_head', 'compliance', 'it'];

describe('getHomePath', () => {
  it.each(ROLES)('lands %s on Home, which every role may open (no redirect loop)', (role) => {
    expect(getHomePath(role)).toBe('/home');
  });

  it('is case-insensitive and safe for unknown roles', () => {
    expect(getHomePath('NURSE')).toBe('/home');
    expect(getHomePath('visitor')).toBeNull();
    expect(getHomePath(undefined)).toBeNull();
  });
});

describe('getPatientPath', () => {
  it('opens the patient record for every clinical role', () => {
    expect(getPatientPath('nurse', 'p1')).toBe('/patients/p1');
    expect(getPatientPath('doctor', 'p1')).toBe('/patients/p1');
    expect(hasAccess('nurse', 'patients')).toBe(true);
  });
});

describe('reviewDecide', () => {
  it('is nurse-only, matching the backend', () => {
    expect(ROLES.filter((r) => hasAccess(r, 'reviewDecide'))).toEqual(['nurse']);
  });
});

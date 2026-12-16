import { describe, it, expect } from 'vitest';
import { OLD_URL_REDIRECTS, ROUTES, canOpenPath, navFor, navItemForPath } from '../routes';

const ids = (role) => navFor(role).map((i) => i.id);

describe('navFor', () => {
  it('shows each role only the sections it can open', () => {
    expect(ids('nurse')).toEqual(['home', 'verify', 'documents', 'patients', 'policies']);
    expect(ids('doctor')).toEqual(['home', 'verify', 'documents', 'patients', 'insights', 'policies']);
    expect(ids('hospital_admin')).toEqual(['home', 'verify', 'documents', 'patients', 'insights', 'policies', 'quality', 'compliance', 'settings']);
    expect(ids('department_head')).toEqual(['home', 'insights', 'quality']);
    expect(ids('compliance')).toEqual(['home', 'policies', 'compliance']);
    expect(ids('it')).toEqual(['home', 'policies', 'settings']);
  });

  it('links a section to the first page the role may open', () => {
    const insights = (role) => navFor(role).find((i) => i.id === 'insights');
    expect(insights('doctor').to).toBe('/insights/reports');
    expect(insights('doctor').sections.map((s) => s.label)).toEqual(['Reports', 'Schedules']);
    expect(insights('hospital_admin').to).toBe('/insights');
    expect(insights('hospital_admin').sections.map((s) => s.label)).toEqual(['Dashboards', 'Reports', 'Schedules']);
    const settings = (role) => navFor(role).find((i) => i.id === 'settings');
    expect(settings('hospital_admin').sections.map((s) => s.label)).toEqual(['Users & access', 'Processing', 'System health']);
    expect(settings('it').to).toBe('/settings/system');
    const compliance = (role) => navFor(role).find((i) => i.id === 'compliance');
    expect(compliance('compliance').sections.map((s) => s.label)).toEqual(['Audit log', 'Correction log', 'Upload log']);
    // The audit log itself is compliance-only on the server; admins see the other two logs.
    expect(compliance('hospital_admin').to).toBe('/compliance/corrections');
    expect(navFor('department_head').find((i) => i.id === 'quality').sections.map((s) => s.label)).toEqual(['Duplicates', 'Completeness']);
  });

  it('every rail link is a page the role can open', () => {
    for (const role of ['nurse', 'doctor', 'hospital_admin', 'department_head', 'compliance', 'it']) {
      for (const item of navFor(role)) {
        for (const s of item.sections) expect(canOpenPath(role, s.to)).toBe(true);
      }
    }
  });
});

describe('navItemForPath', () => {
  it('keeps the parent section active on its sub-pages', () => {
    const items = navFor('hospital_admin');
    expect(navItemForPath(items, '/patients/p1/timeline').id).toBe('patients');
    expect(navItemForPath(items, '/insights/reports').id).toBe('insights');
    expect(navItemForPath(items, '/quality/completeness').id).toBe('quality');
    expect(navItemForPath(items, '/home').id).toBe('home');
    expect(navItemForPath(items, '/nowhere')).toBeUndefined();
  });
});

describe('OLD_URL_REDIRECTS', () => {
  it('only point at real routes', () => {
    const paths = new Set(ROUTES.map((r) => r.path));
    for (const to of Object.values(OLD_URL_REDIRECTS)) expect(paths.has(to)).toBe(true);
  });
});

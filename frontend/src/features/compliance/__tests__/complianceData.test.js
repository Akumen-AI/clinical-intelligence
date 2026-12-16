import { describe, it, expect } from 'vitest';
import { actorLabel, contextRows, dayRange, describeChange, pageOf } from '../complianceData';

describe('dayRange', () => {
  it('covers whole days at both ends', () => {
    expect(dayRange('2026-12-01', '2026-12-02')).toEqual({ start_date: '2026-12-01T00:00:00', end_date: '2026-12-02T23:59:59' });
    expect(dayRange('', '')).toEqual({ start_date: undefined, end_date: undefined });
  });
});

describe('pageOf', () => {
  it('uses the extra row only to know that an older page exists', () => {
    expect(pageOf([1, 2, 3], 2)).toEqual({ rows: [1, 2], hasMore: true });
    expect(pageOf([1, 2], 2)).toEqual({ rows: [1, 2], hasMore: false });
    expect(pageOf(undefined, 2)).toEqual({ rows: [], hasMore: false });
  });
});

describe('describeChange', () => {
  it('shows values only when the server sent them', () => {
    const edit = { action: 'edit', value_changed: true, before_value: 'Metfromin', after_value: 'Metformin' };
    expect(describeChange({ ...edit, values_visible: true })).toEqual({ text: 'Value changed', before: 'Metfromin', after: 'Metformin' });
    expect(describeChange({ ...edit, values_visible: false, before_value: null, after_value: null })).toEqual({ text: 'Value changed', before: null, after: null });
    expect(describeChange({ action: 'edit', value_changed: false }).text).toBe('Unchanged');
    expect(describeChange({ action: 'reject', values_visible: true, before_value: 'Nuts' })).toEqual({ text: 'Value rejected', before: 'Nuts', after: null });
    expect(describeChange({ action: 'accept', values_visible: false }).text).toBe('Kept as read');
  });
});

describe('actorLabel', () => {
  it('names the person and role, or says there was none', () => {
    expect(actorLabel('ana@h.org', 'nurse')).toBe('ana@h.org · Nurse');
    expect(actorLabel('ana@h.org', 'other')).toBe('ana@h.org');
    expect(actorLabel(null)).toBe('System or removed account');
  });
});

describe('contextRows', () => {
  it('labels keys and keeps nested values readable', () => {
    expect(contextRows({ document_id: 'd1', fields: ['a', 'b'] })).toEqual([['Document ID', 'd1'], ['Fields', '["a","b"]']]);
    expect(contextRows(null)).toEqual([]);
  });
});

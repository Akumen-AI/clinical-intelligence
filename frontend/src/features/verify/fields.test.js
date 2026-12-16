import { describe, it, expect } from 'vitest';
import {
  confidenceBand, fieldMeta, identityMatch, normDate, parseIdentity, parseValue, serializeValue, summarize,
} from './fields';

const meds = fieldMeta('medications');
const vitals = fieldMeta('vitals');

describe('parseValue / serializeValue', () => {
  it('round-trips a medication list, dropping empty rows and blanks', () => {
    const raw = JSON.stringify([{ medication_name: 'Metformin', dosage: '500mg', frequency: 'BD', route: null }]);
    const parsed = parseValue(raw, meds);
    expect(parsed.kind).toBe('list');
    expect(parsed.value[0]).toMatchObject({ medication_name: 'Metformin', dosage: '500mg', route: '' });
    parsed.value.push(Object.fromEntries(meds.keys.map(([k]) => [k, ''])));
    const out = JSON.parse(serializeValue(parsed));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ medication_name: 'Metformin', route: null });
  });

  it('accepts a list of strings where objects are expected', () => {
    expect(parseValue('["Metformin 500mg"]', meds).value[0].medication_name).toBe('Metformin 500mg');
  });

  it('falls back to text when a structured value does not parse', () => {
    expect(parseValue('BP 142/88, HR 76', vitals)).toEqual({ kind: 'text', value: 'BP 142/88, HR 76' });
  });

  it('gives an empty structure for a missing value', () => {
    expect(parseValue(null, meds)).toEqual({ kind: 'list', value: [] });
    expect(Object.keys(parseValue(null, vitals).value)).toContain('blood_pressure');
  });

  it('treats unknown fields as text', () => {
    expect(fieldMeta('ward_number')).toMatchObject({ label: 'Ward number', group: 'other', kind: 'text' });
    expect(serializeValue(parseValue('"4B"', fieldMeta('ward_number')))).toBe('4B');
  });
});

describe('summarize', () => {
  it('lists items, then says how many more', () => {
    const raw = JSON.stringify(['A', 'B', 'C', 'D', 'E'].map((n) => ({ medication_name: n })));
    expect(summarize(raw, meds)).toEqual(['A', 'B', 'C', 'and 2 more']);
  });

  it('labels object parts and says when nothing was extracted', () => {
    expect(summarize('{"blood_pressure":"142/88","heart_rate":"76"}', vitals)).toEqual(['Blood pressure 142/88 · Heart rate 76']);
    expect(summarize(null, vitals)).toEqual(['Nothing extracted']);
  });
});

describe('confidenceBand', () => {
  it('maps scores to bands around the routing threshold', () => {
    expect(confidenceBand(0.85)).toBe('high');
    expect(confidenceBand(0.62)).toBe('check');
    expect(confidenceBand(0.3)).toBe('low');
    expect(confidenceBand(0.75, 0.7)).toBe('high');
    expect(confidenceBand(undefined)).toBe('low');
  });
});

describe('identity matching', () => {
  const doc = parseIdentity('{"name":"Reyes, Daniel","dob":"12/04/1958","gender":"M","patient_id":"mrn-2006"}');

  it('reads the identity written on the document', () => {
    expect(doc).toEqual({ name: 'Reyes, Daniel', dob: '12/04/1958', sex: 'M', mrn: 'mrn-2006' });
  });

  it('matches names in any order, MRNs in any case', () => {
    const m = identityMatch(doc, { name: 'Daniel Reyes', dob: '1958-04-12', mrn: 'MRN-2006' });
    expect(m.name).toBe(true);
    expect(m.mrn).toBe(true);
  });

  it('never guesses an ambiguous day/month: it leaves it to the person', () => {
    expect(identityMatch(doc, { name: 'x', dob: '1958-04-12' }).dob).toBeNull();
    expect(identityMatch({ dob: '25/04/1958' }, { dob: '1958-04-25' }).dob).toBe(true);
    expect(identityMatch({ dob: '25/04/1958' }, { dob: '1958-04-26' }).dob).toBe(false);
    expect(normDate('25/04/1958')).toBe('1958-04-25');
    expect(normDate('04/25/1958')).toBe('1958-04-25');
  });

  it('says "nothing to compare" rather than "different" when a side is blank', () => {
    expect(identityMatch({ name: 'A', dob: '', mrn: '' }, { name: 'B', dob: '1950-01-01', mrn: 'M' })).toEqual({ name: false, dob: null, mrn: null, score: 0 });
  });
});

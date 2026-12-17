import { describe, it, expect } from 'vitest';
import {
  completenessSummary, documentedFrom, matchReasons, matchStrength, mergeMoves, mrnText, patientLabel, recordCount,
} from '../qualityData';

describe('matchStrength', () => {
  it('words a score as a band, never a percentage', () => {
    expect(matchStrength(0.93)).toBe('Strong match');
    expect(matchStrength(0.84)).toBe('Likely match');
    expect(matchStrength(0.5)).toBe('Possible match');
    expect(matchStrength(undefined)).toBe('Possible match');
  });
});

describe('matchReasons', () => {
  it('turns reason codes into words', () => {
    expect(matchReasons(['name', 'dob', 'partial_id'])).toEqual(['Similar name', 'Same date of birth', 'Similar record number']);
  });
});

describe('mergeMoves', () => {
  it('lists only what there is, in plain words', () => {
    expect(mergeMoves({ documents: 1, visits: 0, medications: 2, allergies: 1 })).toEqual(['1 document', '2 medications', '1 allergy']);
    expect(mergeMoves({ allergies: 3, lab_results: 1 })).toEqual(['1 lab result', '3 allergies']);
    expect(mergeMoves({})).toEqual([]);
    expect(recordCount({ documents: 1, medications: 2 })).toBe(3);
  });
});

describe('patientLabel', () => {
  it('falls back to the MRN, then to a neutral label', () => {
    expect(patientLabel({ name: 'Maria Lopez' })).toBe('Maria Lopez');
    expect(patientLabel({ mrn: 'MRN-2006' })).toBe('MRN-2006');
    expect(patientLabel({ mrn: '12345' })).toBe('MRN 12345');
    expect(patientLabel(null)).toBe('Unnamed record');
  });
});

describe('mrnText', () => {
  it('adds the label only when the value lacks it', () => {
    expect(mrnText('MRN-2006')).toBe('MRN-2006');
    expect(mrnText('12345')).toBe('MRN 12345');
    expect(mrnText(null)).toBe('');
  });
});

describe('completenessSummary', () => {
  it('counts complete patients and the share documented', () => {
    const out = completenessSummary([
      { missing_fields: [], total_required: 5, total_documented: 5 },
      { missing_fields: ['Onset date'], total_required: 5, total_documented: 4 },
    ]);
    expect(out).toEqual({ complete: 1, documentedShare: 0.9 });
    expect(completenessSummary([]).documentedShare).toBeNull();
  });
});

describe('documentedFrom', () => {
  it('says where documented items came from', () => {
    expect(documentedFrom([{ source: 'Clinician note' }, { source: 'Clinician note' }, { source: 'Allergy record' }])).toBe('2 from notes, 1 from records');
    expect(documentedFrom([{ source: 'Medication record' }])).toBe('1 from records');
    expect(documentedFrom([])).toBe('');
  });
});

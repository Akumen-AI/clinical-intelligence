import { describe, it, expect } from 'vitest';
import {
  ageFrom, allergyState, eventLabel, groupEventsByMonth, labSeries, meaningfulFlag, safeContextPanel, splitMedications,
} from '../patientData';

describe('ageFrom', () => {
  const now = new Date(2026, 11, 16);
  it('counts whole years, before and after the birthday', () => {
    expect(ageFrom('1958-04-12', now)).toBe(68);
    expect(ageFrom('1958-12-17', now)).toBe(67);
  });
  it('returns null for missing or unreadable dates', () => {
    expect(ageFrom(null, now)).toBeNull();
    expect(ageFrom('not a date', now)).toBeNull();
  });
});

describe('allergyState', () => {
  it('puts severe allergies first and flags them', () => {
    const s = allergyState([{ allergen: 'Latex', severity: 'mild' }, { allergen: 'Penicillin', reaction: 'Anaphylaxis' }]);
    expect(s).toMatchObject({ kind: 'present', severe: true });
    expect(s.items[0].allergen).toBe('Penicillin');
  });
  it('tells "no known allergies (recorded)" apart from "nothing recorded"', () => {
    expect(allergyState([{ allergen: 'NKDA' }]).kind).toBe('nka');
    expect(allergyState([{ allergen: 'No known allergies' }]).kind).toBe('nka');
    expect(allergyState([]).kind).toBe('unknown');
  });
});

describe('labSeries', () => {
  it('groups by test, orders points by date, and knows when a trend can be drawn', () => {
    const series = labSeries([
      { id: '2', test_name: 'HbA1c', value_numeric: 8.1, unit: '%', flag: 'H', recorded_at: '2026-12-06', source_field_id: 'f2' },
      { id: '1', test_name: 'HbA1c', value_numeric: 7.2, unit: '%', recorded_at: '2025-12-01' },
      { id: '3', test_name: 'Blood type', value_text: 'O+', recorded_at: '2020-01-01' },
    ]);
    expect(series[0].name).toBe('HbA1c');
    expect(series[0].points.map((p) => p.value)).toEqual([7.2, 8.1]);
    expect(series[0].latest).toMatchObject({ text: '8.1', flag: 'H', sourceFieldId: 'f2' });
    expect(series[0].numeric).toBe(true);
    expect(series[1].numeric).toBe(false);
  });
});

describe('meaningfulFlag', () => {
  it('shows abnormal flags in words and hides normal ones', () => {
    expect(meaningfulFlag('H')).toBe('High');
    expect(meaningfulFlag('low')).toBe('Low');
    expect(meaningfulFlag('Normal')).toBeNull();
    expect(meaningfulFlag('')).toBeNull();
  });
});

describe('splitMedications', () => {
  it('separates active from stopped', () => {
    const { active, stopped } = splitMedications([{ status: 'active' }, { status: null }, { status: 'discontinued' }]);
    expect(active).toHaveLength(2);
    expect(stopped).toHaveLength(1);
  });
});

describe('safeContextPanel (AC-3)', () => {
  it('never carries diagnosis or ICD data into the note-writing panel', () => {
    const panel = safeContextPanel({
      medications: [{ id: 'm', raw_text: 'Metformin', rxnorm_code: '1', icd10_code: 'E11.9', diagnosis: 'T2DM' }],
      prior_results: [{ id: 'l', raw_text: 'HbA1c 8.1', loinc_code: '4548-4', condition: 'diabetes' }],
      diagnoses: [{ raw_text: 'Type 2 diabetes' }],
      history: ['Admitted 5 Dec 2026'],
    });
    expect(JSON.stringify(panel)).not.toMatch(/icd10|E11|T2DM|diabetes|diagnos/i);
    expect(panel.medications[0]).toEqual({ id: 'm', raw_text: 'Metformin', rxnorm_code: '1' });
    expect(panel.history[0].text).toBe('Admitted 5 Dec 2026');
  });

  it('shows allergies sent as text, so a recorded allergy is never "none recorded"', () => {
    const panel = safeContextPanel({ allergies: ['Contrast dye: Anaphylaxis (severe)', ''] });
    expect(panel.allergies).toEqual([{ id: 'a0', text: 'Contrast dye: Anaphylaxis (severe)' }]);
  });
});

describe('timeline helpers', () => {
  it('groups events by month, newest first', () => {
    const groups = groupEventsByMonth([
      { event_id: 'a', event_date: '2026-06-14' }, { event_id: 'b', event_date: '2026-12-09' }, { event_id: 'c', event_date: '2026-12-05' },
    ]);
    expect(groups.map((g) => g.events.map((e) => e.event_id))).toEqual([['b', 'c'], ['a']]);
  });
  it('labels event types in words', () => {
    expect(eventLabel('lab_results')).toBe('Lab result');
    expect(eventLabel('LabResult')).toBe('Lab result');
    expect(eventLabel('Clinical Note')).toBe('Clinical note');
    expect(eventLabel('weird_thing')).toBe('Weird thing');
  });
});

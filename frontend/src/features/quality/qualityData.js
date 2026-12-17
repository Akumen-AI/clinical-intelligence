/** Pure helpers for Record quality: duplicate pairs and documentation gaps. */

/** A similarity score as a band a person can weigh, never a percentage. */
export const matchStrength = (score) => {
  if (typeof score !== 'number' || Number.isNaN(score)) return 'Possible match';
  if (score >= 0.9) return 'Strong match';
  if (score >= 0.8) return 'Likely match';
  return 'Possible match';
};

const REASON_WORDS = { name: 'Similar name', dob: 'Same date of birth', partial_id: 'Similar record number' };
export const matchReasons = (reasons = []) => reasons.map((r) => REASON_WORDS[r] || r);

/** The identifying fields compared side by side, in reading order. */
export const COMPARE_FIELDS = [
  ['name', 'Name'],
  ['dob', 'Date of birth'],
  ['sex', 'Sex'],
  ['mrn', 'MRN'],
];

/** How two values compare, in words, with the badge tone that goes with it. */
export const COMPARISON = {
  same: { label: 'Same', tone: 'success' },
  similar: { label: 'Similar', tone: 'caution' },
  different: { label: 'Different', tone: 'critical' },
  missing: { label: 'Not recorded', tone: 'neutral' },
};

const RECORD_WORDS = [
  ['documents', 'document'],
  ['visits', 'visit'],
  ['notes', 'note'],
  ['medications', 'medication'],
  ['lab_results', 'lab result'],
  ['vitals', 'vital sign'],
  ['procedures', 'procedure'],
  ['allergies', 'allergy'],
];
const plural = (n, word) => `${n} ${n === 1 ? word : word === 'allergy' ? 'allergies' : `${word}s`}`;

/** What a merge moves from the discarded record, as phrases; empty when there is nothing. */
export const mergeMoves = (records = {}) => RECORD_WORDS
  .filter(([key]) => (records[key] || 0) > 0)
  .map(([key, word]) => plural(records[key], word));

export const recordCount = (records = {}) => Object.values(records).reduce((a, n) => a + (Number(n) || 0), 0);

/** An MRN as written, with the label only when the value doesn't already carry it. */
export const mrnText = (mrn) => (!mrn ? '' : /^mrn/i.test(String(mrn)) ? String(mrn) : `MRN ${mrn}`);

export const patientLabel = (p) => p?.name || (p?.mrn ? mrnText(p.mrn) : 'Unnamed record');

/** Patients with nothing missing, and the share of checklist items documented overall. */
export const completenessSummary = (patients = []) => {
  const complete = patients.filter((p) => !p.missing_fields.length).length;
  const required = patients.reduce((a, p) => a + p.total_required, 0);
  const documented = patients.reduce((a, p) => a + p.total_documented, 0);
  return { complete, documentedShare: required ? documented / required : null };
};

/** Where a patient's documented items came from, in a few words: "2 from notes, 1 from records". */
export const documentedFrom = (items = []) => {
  const notes = items.filter((d) => d.source === 'Clinician note').length;
  const records = items.length - notes;
  return [notes && `${notes} from notes`, records && `${records} from records`].filter(Boolean).join(', ');
};

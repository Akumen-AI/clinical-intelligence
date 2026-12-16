/**
 * What each extracted field is, how to show it, and how to edit it.
 * Shapes follow the extraction schema in backend app/services/extraction/base.py:
 * objects (vitals, patient_identifier, ordering_physician), lists of objects
 * (medications, diagnosis, lab_results), lists of strings (symptoms, procedures), text.
 */

export const GROUPS = [
  ['identity', 'Identity'],
  ['encounter', 'Encounter'],
  ['clinical', 'Clinical'],
  ['medications', 'Medications'],
  ['results', 'Results'],
  ['other', 'Other'],
];

const FIELD_META = {
  patient_assignment: { label: 'Patient', group: 'identity', kind: 'patient' },
  patient_identifier: {
    label: 'Patient details on the document', group: 'identity', kind: 'object',
    keys: [['name', 'Name'], ['dob', 'Date of birth'], ['gender', 'Sex'], ['patient_id', 'MRN or ID']],
  },
  document_date: { label: 'Document date', group: 'encounter', kind: 'text' },
  ordering_physician: {
    label: 'Ordering clinician', group: 'encounter', kind: 'object',
    keys: [['name', 'Name'], ['department', 'Department'], ['npi_or_license', 'Licence number']],
  },
  diagnosis: {
    label: 'Diagnoses', group: 'clinical', kind: 'list', item: 'diagnosis',
    keys: [['condition_name', 'Condition'], ['icd10_code', 'ICD-10'], ['notes', 'Notes']],
  },
  symptoms: { label: 'Symptoms', group: 'clinical', kind: 'strings', item: 'symptom' },
  procedures: { label: 'Procedures', group: 'clinical', kind: 'strings', item: 'procedure' },
  medications: {
    label: 'Medications', group: 'medications', kind: 'list', item: 'medication',
    keys: [['medication_name', 'Drug'], ['dosage', 'Dose'], ['route', 'Route'], ['frequency', 'Frequency'],
      ['duration', 'Duration'], ['instructions', 'Instructions']],
  },
  lab_results: {
    label: 'Lab results', group: 'results', kind: 'list', item: 'result',
    keys: [['test_name', 'Test'], ['value', 'Value'], ['unit', 'Unit'], ['reference_range', 'Reference range'], ['flag', 'Flag']],
  },
  vitals: {
    label: 'Vital signs', group: 'results', kind: 'object',
    keys: [['blood_pressure', 'Blood pressure'], ['heart_rate', 'Heart rate'], ['respiratory_rate', 'Respiratory rate'],
      ['temperature', 'Temperature'], ['spo2', 'Oxygen saturation'], ['weight', 'Weight'], ['height', 'Height'], ['bmi', 'BMI']],
  },
};

const humanize = (name = '') => {
  const s = String(name).replace(/[_.]+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : 'Field';
};

export const fieldMeta = (name) => FIELD_META[name] || { label: humanize(name), group: 'other', kind: 'text' };

const tryJson = (raw) => {
  if (raw == null) return null;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

const blank = (v) => v == null || (typeof v === 'string' && v.trim() === '');
const text = (v) => (blank(v) ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/**
 * The editable value for a field: { kind, value }. A structured field whose text does not
 * parse falls back to plain text, so the reviewer can still correct it.
 */
export const parseValue = (raw, meta) => {
  const data = tryJson(raw);
  switch (meta.kind) {
    case 'object': {
      if (data == null) return { kind: 'object', value: Object.fromEntries(meta.keys.map(([k]) => [k, ''])) };
      if (typeof data !== 'object' || Array.isArray(data)) return { kind: 'text', value: text(data) };
      return { kind: 'object', value: Object.fromEntries(meta.keys.map(([k]) => [k, text(data[k])])) };
    }
    case 'list': {
      if (data == null) return { kind: 'list', value: [] };
      const arr = Array.isArray(data) ? data : [data];
      if (arr.some((x) => typeof x !== 'object' && typeof x !== 'string')) return { kind: 'text', value: text(data) };
      return {
        kind: 'list',
        value: arr.map((x) => (typeof x === 'string'
          ? Object.fromEntries(meta.keys.map(([k], i) => [k, i === 0 ? x : '']))
          : Object.fromEntries(meta.keys.map(([k]) => [k, text(x?.[k])])))),
      };
    }
    case 'strings': {
      if (data == null) return { kind: 'strings', value: [] };
      const arr = Array.isArray(data) ? data : [data];
      return { kind: 'strings', value: arr.map((x) => (typeof x === 'object' && x ? text(Object.values(x)[0]) : text(x))) };
    }
    default:
      return { kind: 'text', value: text(data) };
  }
};

/** Back to the string the API stores. Empty strings become null; empty list items are dropped. */
export const serializeValue = ({ kind, value }) => {
  const clean = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, blank(v) ? null : String(v).trim()]));
  switch (kind) {
    case 'object': return JSON.stringify(clean(value));
    case 'list': return JSON.stringify(value.filter((row) => Object.values(row).some((v) => !blank(v))).map(clean));
    case 'strings': return JSON.stringify(value.map((s) => String(s).trim()).filter(Boolean));
    default: return String(value ?? '').trim();
  }
};

/** Up to `max` short lines describing the value, for the field list and dialogs. */
export const summarize = (raw, meta, max = 3) => {
  const { kind, value } = parseValue(raw, meta);
  let lines;
  if (kind === 'object') {
    lines = [meta.keys.filter(([k]) => !blank(value[k])).map(([k, l]) => `${l} ${value[k]}`).join(' · ')].filter(Boolean);
  } else if (kind === 'list') {
    lines = value.map((row) => meta.keys.map(([k]) => row[k]).filter((v) => !blank(v)).join(' · ')).filter(Boolean);
  } else if (kind === 'strings') {
    lines = value.length ? [value.filter(Boolean).join(', ')] : [];
  } else {
    lines = blank(value) ? [] : [value];
  }
  if (!lines.length) return ['Nothing extracted'];
  return lines.length > max ? [...lines.slice(0, max), `and ${lines.length - max} more`] : lines;
};

/**
 * Confidence as a band a person can act on, never a decimal.
 * Low: likely wrong. Check: compare with the document. High: at or above the routing threshold.
 */
export const confidenceBand = (score, threshold = 0.8) => {
  if (typeof score !== 'number' || Number.isNaN(score)) return 'low';
  if (score >= threshold) return 'high';
  if (score >= 0.5) return 'check';
  return 'low';
};

/** The identity written on the document: { name, dob, sex, mrn } from a patient_assignment value. */
export const parseIdentity = (raw) => {
  const data = tryJson(raw);
  if (!data || typeof data !== 'object') return { name: typeof data === 'string' ? data : '', dob: '', sex: '', mrn: '' };
  return { name: text(data.name), dob: text(data.dob), sex: text(data.gender || data.sex), mrn: text(data.patient_id || data.mrn) };
};

const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
const normMrn = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');
/** Dates as YYYY-MM-DD when unambiguous (ISO, or DD/MM/YYYY when the day is over 12). */
export const normDate = (s) => {
  const v = String(s || '').trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a > 12) return `${m[3]}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`;
    if (b > 12) return `${m[3]}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
    return a === b ? `${m[3]}-${String(a).padStart(2, '0')}-${String(a).padStart(2, '0')}` : `ambiguous:${v}`;
  }
  return v.toLowerCase();
};

/**
 * Which parts of a candidate patient match the document: { name, dob, mrn, score }.
 * Each is true, false, or null when there is nothing to compare (a side is blank) or the
 * comparison cannot be made safely (an ambiguous date): the person compares those by eye.
 */
export const identityMatch = (doc, patient) => {
  const cmp = (a, b, norm) => (blank(a) || blank(b) ? null : norm(a) === norm(b));
  const name = cmp(doc.name, patient.name, normName);
  // An ambiguous date (04/05/1958) cannot be compared automatically: say so, don't guess.
  const dates = [normDate(doc.dob), normDate(patient.dob)];
  const dob = dates.some((d) => d.startsWith('ambiguous:')) && !blank(doc.dob) && !blank(patient.dob)
    ? null
    : cmp(doc.dob, patient.dob, normDate);
  const mrn = cmp(doc.mrn, patient.mrn, normMrn);
  return { name, dob, mrn, score: [name, dob, mrn].filter(Boolean).length };
};

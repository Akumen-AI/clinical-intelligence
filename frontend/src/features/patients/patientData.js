import { parseServerDate } from '../../utils/time';

/** Whole years between a date of birth and now, or null when the date cannot be read. */
export const ageFrom = (dob, now = new Date()) => {
  const d = parseServerDate(dob);
  if (!d) return null;
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
};

const NKA = /^(nka|nkda|no known (drug )?allerg(y|ies)|none known)\.?$/i;

/**
 * The allergy situation, in the three states that must never look alike:
 *   present (severe or not), nka (recorded as no known allergies), unknown (nothing recorded).
 */
export const allergyState = (allergies = []) => {
  const real = allergies.filter((a) => a?.allergen && !NKA.test(String(a.allergen).trim()));
  if (real.length) {
    const rank = (a) => (/severe|anaphyla/i.test(`${a.severity} ${a.reaction}`) ? 0 : 1);
    const items = [...real].sort((a, b) => rank(a) - rank(b));
    return { kind: 'present', severe: rank(items[0]) === 0, items };
  }
  if (allergies.some((a) => a?.allergen && NKA.test(String(a.allergen).trim()))) return { kind: 'nka', severe: false, items: [] };
  return { kind: 'unknown', severe: false, items: [] };
};

/** Lab results grouped by test, oldest to newest, newest-updated test first. */
export const labSeries = (results = []) => {
  const byTest = new Map();
  for (const r of results) {
    const name = r.test_name || r.raw_text || 'Result';
    const list = byTest.get(name) || [];
    list.push(r);
    byTest.set(name, list);
  }
  return [...byTest.entries()].map(([name, list]) => {
    const points = list
      .map((r) => ({
        id: r.id,
        date: parseServerDate(r.recorded_at),
        value: typeof r.value_numeric === 'number' ? r.value_numeric : null,
        text: r.value_text ?? (r.value_numeric != null ? String(r.value_numeric) : r.raw_text),
        unit: r.unit || '',
        flag: r.flag || null,
        sourceFieldId: r.source_field_id || null,
        loinc: r.loinc_code || null,
      }))
      .sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
    const latest = points[points.length - 1];
    return { name, points, latest, numeric: points.filter((p) => p.value != null).length >= 2, loinc: latest.loinc };
  }).sort((a, b) => (b.latest.date?.getTime() ?? 0) - (a.latest.date?.getTime() ?? 0));
};

/** A flag worth showing ("High", "Low", "Abnormal"); "Normal" and blanks are not. */
export const meaningfulFlag = (flag) => {
  const f = String(flag || '').trim();
  if (!f || /^(n|normal|wnl)$/i.test(f)) return null;
  if (/^h/i.test(f)) return 'High';
  if (/^l/i.test(f)) return 'Low';
  return f[0].toUpperCase() + f.slice(1).toLowerCase();
};

/** Active medications first; stopped ones separately with when and why. */
export const splitMedications = (meds = []) => ({
  active: meds.filter((m) => !m.status || /active/i.test(m.status)),
  stopped: meds.filter((m) => m.status && !/active/i.test(m.status)),
});

/**
 * AC-3 guard for the note-writing context panel: only medications, allergies, prior results
 * and history, keeping only display fields. Any diagnosis or ICD data slipped into the
 * payload is dropped, so nothing here can read as a clinical suggestion.
 */
export const safeContextPanel = (panel) => ({
  medications: (panel?.medications ?? []).map(({ id, raw_text, rxnorm_code }) => ({ id, raw_text, rxnorm_code })),
  // The server sends allergies as text ("Contrast dye: Anaphylaxis (severe)"); objects are accepted too.
  allergies: (panel?.allergies ?? []).map((a, i) => (typeof a === 'string'
    ? { id: `a${i}`, text: a }
    : { id: a.id ?? `a${i}`, text: [a.allergen, a.reaction && `: ${a.reaction}`, a.severity && ` (${String(a.severity).toLowerCase()})`].filter(Boolean).join('') })).filter((a) => a.text),
  priorResults: (panel?.prior_results ?? []).map(({ id, raw_text, loinc_code }) => ({ id, raw_text, loinc_code })),
  history: (panel?.history ?? []).map((h, i) => (typeof h === 'string'
    ? { id: `h${i}`, text: h }
    : { id: h.id ?? `h${i}`, text: h.raw_text ?? h.summary ?? h.text ?? '' })).filter((h) => h.text),
});

const EVENT_LABELS = {
  document: 'Document', document_date: 'Document', diagnosis: 'Diagnosis', diagnoses: 'Diagnosis',
  procedure: 'Procedure', procedures: 'Procedure', medication: 'Medication', medications: 'Medication',
  lab_result: 'Lab result', lab_results: 'Lab result', vital: 'Vital signs', vitals: 'Vital signs',
};
/** "lab_results", "LabResult" or "Clinical Note" → "Lab result", "Clinical note". */
export const eventLabel = (type) => {
  if (!type) return 'Event';
  if (EVENT_LABELS[type]) return EVENT_LABELS[type];
  const words = String(type).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  const key = words.replace(/ /g, '_');
  return EVENT_LABELS[key] || words[0].toUpperCase() + words.slice(1);
};

/** Events newest first, grouped under month headings: [{ key, title, events }]. */
export const groupEventsByMonth = (events = []) => {
  const sorted = [...events].sort((a, b) => (parseServerDate(b.event_date)?.getTime() ?? 0) - (parseServerDate(a.event_date)?.getTime() ?? 0));
  const groups = [];
  for (const e of sorted) {
    const d = parseServerDate(e.event_date);
    const key = d ? `${d.getFullYear()}-${d.getMonth()}` : 'undated';
    const title = d ? d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'Date not recorded';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.events.push(e);
    else groups.push({ key, title, events: [e] });
  }
  return groups;
};
